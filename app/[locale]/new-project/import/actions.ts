"use server"

import { cookies } from "next/headers"
import { createServerActionSupabaseClient, createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { isAdminUser } from "@/lib/auth-utils"
import { checkRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { spaceLabelSingular } from "@/lib/type-labels"
import { escapeCtrlInJsonStrings, importProjectFromUrl, LOCALE_NAMES, type ImportOwner, type ScrapeResult } from "@/lib/projects/import-from-url"

export type { ScrapeResult } from "@/lib/projects/import-from-url"

async function getDescriptionLocale(): Promise<string> {
  const cookieStore = await cookies()
  const locale = cookieStore.get("NEXT_LOCALE")?.value ?? "en"
  return LOCALE_NAMES[locale] ?? "English"
}

export async function scrapeAndCreateProject(rawUrl: string, adminCompanyId?: string): Promise<ScrapeResult> {
  // 1. Auth
  const supabase = await createServerActionSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "You must be signed in." }

  // 2. Rate limit — 5 scrapes per user per hour
  const rl = await checkRateLimit(`scrape:${user.id}`, { limit: 5, window: 3600 })
  if (!rl.success) return { error: "Too many attempts. Please try again in an hour." }

  // 3. URL validation
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return { error: "Please enter a valid URL (including https://)." }
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    return { error: "Only http/https URLs are supported." }
  }

  // Admin mode: skip domain verification, use provided company ID.
  // The caller MUST be entitled to that company — this path links the
  // project with the service role, so without the check any signed-in
  // user could attach projects to any company by passing its id.
  let resolvedCompanyId: string | null = adminCompanyId ?? null
  let memberProfessionalId: string | null = null

  if (adminCompanyId) {
    const { data: profileRow } = await supabase
      .from("profiles")
      .select("user_types, admin_role")
      .eq("id", user.id)
      .maybeSingle()
    const isAdmin = !!(profileRow && isAdminUser(profileRow.user_types, profileRow.admin_role))
    if (!isAdmin) {
      // Not an admin — allow only if they actually edit this company
      // (owner / team member), same rule the RLS helper enforces.
      const { data: canEdit } = await (supabase as unknown as {
        rpc: (fn: string, params: Record<string, unknown>) => Promise<{ data: boolean | null }>
      }).rpc("is_company_editor", { p_company_id: adminCompanyId })
      if (!canEdit) return { error: "You don't have access to that company." }
    }
  }

  if (!adminCompanyId) {
    // 3b. Domain verification — URL must match company's verified domain
    const { data: proRow } = await supabase
      .from("professionals")
      .select("id, company_id")
      .eq("user_id", user.id)
      .maybeSingle()

    if (!proRow?.company_id) {
      return { error: "You need a company profile to import projects." }
    }

    resolvedCompanyId = proRow.company_id
    memberProfessionalId = proRow.id

    const { data: companyRow } = await supabase
      .from("companies")
      .select("domain, is_verified")
      .eq("id", proRow.company_id)
      .maybeSingle()

    // TODO: Remove development bypass after testing
    if (process.env.NODE_ENV !== "development") {
      if (!companyRow?.domain) {
        return { error: "Add your website domain in company settings before importing." }
      }
      if (!companyRow.is_verified) {
        return { error: "Verify your website domain in company settings before importing." }
      }

      const stripWww = (h: string) => h.replace(/^www\./, "").toLowerCase()
      const companyDomain = stripWww(companyRow.domain.replace(/^https?:\/\//i, "").split("/")[0])
      const urlDomain = stripWww(url.hostname)

      if (urlDomain !== companyDomain) {
        return { error: `This URL doesn't match your verified domain (${companyDomain}).` }
      }
    }
  }

  const owner: ImportOwner | null = adminCompanyId
    ? { kind: "company", companyId: adminCompanyId }
    : resolvedCompanyId && memberProfessionalId
      ? { kind: "member", companyId: resolvedCompanyId, professionalId: memberProfessionalId, email: user.email ?? "" }
      : null
  return importProjectFromUrl({
    supabase,
    service: createServiceRoleSupabaseClient(),
    url,
    actorUserId: user.id,
    owner,
    localeName: await getDescriptionLocale(),
  })
}

export type RegenerateResult = { description: string; body?: string } | { error: string }

export async function regenerateDescription(projectId: string): Promise<RegenerateResult> {
  // Auth
  const supabase = await createServerActionSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Not authenticated." }

  // Admins may regenerate any project (the edit page grants them access);
  // everyone else stays scoped to their own projects via client_id.
  const { data: profileRow } = await supabase
    .from("profiles")
    .select("user_types, admin_role")
    .eq("id", user.id)
    .maybeSingle()
  const isAdmin = !!(profileRow && isAdminUser(profileRow.user_types, profileRow.admin_role))
  const db = isAdmin ? createServiceRoleSupabaseClient() : supabase

  // Fetch current project state
  let projQuery = db
    .from("projects")
    .select("title, description, project_year, location, building_type, project_type, address_city, style_preferences, kind, primary_space:spaces!projects_primary_space_id_fkey(slug)")
    .eq("id", projectId)
  if (!isAdmin) projQuery = projQuery.eq("client_id", user.id)
  const { data: proj } = await projQuery.single()

  if (!proj) return { error: "Project not found." }

  if (!process.env.ANTHROPIC_API_KEY) {
    return { error: "AI generation is not configured." }
  }

  // Fetch project photos for visual context (up to 6)
  const { data: photos } = await db
    .from("project_photos")
    .select("url")
    .eq("project_id", projectId)
    .order("order_index", { ascending: true })
    .limit(6)

  // Ruimteproject: de tekst gaat over de ruimte, niet over het huis.
  const spaceSlug = (proj as any).kind === "partial" ? ((proj as any).primary_space?.slug as string | undefined) ?? null : null
  const spaceName = spaceSlug ? spaceLabelSingular(spaceSlug, "en") ?? spaceSlug : null
  const context = [
    `Title: ${proj.title}`,
    spaceName             ? `Space: ${spaceName}`                     : null,
    proj.address_city     ? `City: ${proj.address_city}`              : null,
    proj.location         ? `Location: ${proj.location}`              : null,
    proj.project_year     ? `Year: ${proj.project_year}`              : null,
    proj.building_type    ? `${spaceName ? "In a" : "Building type:"} ${proj.building_type}` : null,
    !spaceName && proj.project_type ? `Scope: ${proj.project_type}` : null,
  ].filter(Boolean).join("\n")

  try {
    const Anthropic = (await import("@anthropic-ai/sdk")).default
    const client = new Anthropic()

    // Build message content with photos if available
    const content: any[] = []

    const photoUrls = (photos ?? []).filter(p => p.url).slice(0, 4)
    if (photoUrls.length > 0) {
      for (const photo of photoUrls) {
        content.push({ type: "image", source: { type: "url", url: photo.url } })
      }
    }

    const userLocale = await getDescriptionLocale()

    content.push({
      type: "text",
      text: `Write copy for this architecture/interior design project on a curated Dutch architecture platform, based on the photos and metadata.

1. "description" — a short intro: 3-4 sentences, 60-80 words. Third-person tone, professional and warm. Capture the project's character, context, and one or two key design decisions.
2. "body" — a continuation shown behind a "Read more" link after the intro: 140-200 words in 2-3 short paragraphs separated by blank lines. Quiet, magazine-like tone; no superlatives, no marketing filler. Only facts visible in the photos or listed in the metadata — never invent materials, dimensions or client details. Do not repeat the intro's sentences.

Also translate the project title to both English and Dutch.
${spaceName ? `
This is a SPACE PROJECT: the project is the ${spaceName.toLowerCase()}, made by a company that designs or builds that space, not the building around it. Write about the ${spaceName.toLowerCase()} itself: its design, layout, materials, details, how it is used and how it connects to its surroundings. Mention the building at most once, as context. Do not describe the architecture or other rooms of the house.
` : ""}
Return a JSON object with "en" and "nl" keys, each containing "title", "description" and "body" in that language.
The JSON must be strictly valid: escape newlines inside strings as \\n (paragraph breaks in "body" become \\n\\n). Return ONLY the JSON, no markdown code fences or other text.

${context}`,
    })

    // One retry on transient API failures (overload, rate limit, 5xx) —
    // a single hiccup shouldn't surface as "Generation failed".
    const createMessage = () => client.messages.create({
      model: "claude-sonnet-5",
      // Bilingual intro + 140-200-word body + titles, JSON-escaped.
      max_tokens: 3000,
      messages: [{ role: "user", content }],
    })
    let message
    try {
      message = await createMessage()
    } catch (apiErr: any) {
      const status = apiErr?.status ?? 0
      if (status === 429 || status >= 500 || apiErr?.error?.type === "overloaded_error") {
        await new Promise((r) => setTimeout(r, 2000))
        message = await createMessage()
      } else {
        throw apiErr
      }
    }

    const rawText = message.content.find((b) => b.type === "text")?.text?.trim() ?? ""
    if (!rawText) return { error: "Could not generate description. Try again." }

    let enDesc = ""
    let nlDesc = ""
    let enTitle = ""
    let nlTitle = ""
    let enBody = ""
    let nlBody = ""
    {
      const cleaned = rawText.replace(/```json\s*|```\s*/g, "").trim()
      const jsonStart = cleaned.indexOf("{")
      const jsonEnd = cleaned.lastIndexOf("}")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let parsed: any = null
      if (jsonStart !== -1 && jsonEnd > jsonStart) {
        const candidate = cleaned.slice(jsonStart, jsonEnd + 1)
        try {
          parsed = JSON.parse(candidate)
        } catch {
          try { parsed = JSON.parse(escapeCtrlInJsonStrings(candidate)) } catch { /* handled below */ }
        }
      }
      // NEVER fall back to raw model text — a failed parse previously
      // wrote the truncated JSON blob straight into the description.
      if (!parsed) return { error: "Could not generate description. Try again." }
      // Support both flat {"en": "...", "nl": "..."} and nested {"en": {"title": "...", "description": "..."}}
      if (typeof parsed.en === "object") {
        enDesc = (parsed.en?.description ?? "").slice(0, 750)
        nlDesc = (parsed.nl?.description ?? "").slice(0, 750)
        enTitle = (parsed.en?.title ?? "").slice(0, 120)
        nlTitle = (parsed.nl?.title ?? "").slice(0, 120)
        enBody = (parsed.en?.body ?? "").slice(0, 2500)
        nlBody = (parsed.nl?.body ?? "").slice(0, 2500)
      } else {
        enDesc = (parsed.en ?? "").slice(0, 750)
        nlDesc = (parsed.nl ?? "").slice(0, 750)
      }
    }
    if (!enDesc.trim() && !nlDesc.trim()) {
      return { error: "Could not generate description. Try again." }
    }

    // Use the user's locale as the primary description / body
    const description = userLocale === "Dutch" ? nlDesc : enDesc
    const localizedBody = userLocale === "Dutch" ? nlBody : enBody

    // Fetch existing translations to merge
    const { data: existing } = await db.from("projects").select("translations, title").eq("id", projectId).single()
    const translations = (existing?.translations as Record<string, any>) ?? {}
    translations.en = { ...(translations.en ?? {}), description: enDesc }
    translations.nl = { ...(translations.nl ?? {}), description: nlDesc }
    // Expanded editorial body — rendered behind "Read more" on the
    // project page (same field the batch generate-seo-body route fills).
    if (enBody.trim()) translations.en.seo_body = enBody.trim()
    if (nlBody.trim()) translations.nl.seo_body = nlBody.trim()

    // Add title translations (use existing title as EN fallback)
    if (enTitle) translations.en.title = enTitle
    else if (existing?.title) translations.en.title = existing.title
    if (nlTitle) translations.nl.title = nlTitle

    // Update the main title if user locale is Dutch and we have a Dutch title
    const titleUpdate: Record<string, any> = { description, translations }
    if (userLocale === "Dutch" && nlTitle) {
      titleUpdate.title = nlTitle
    }

    // Save to DB
    await db.from("projects").update(titleUpdate).eq("id", projectId)

    return { description, body: localizedBody }
  } catch (err) {
    logger.error("regenerateDescription failed", { projectId }, err as Error)
    return { error: "Generation failed. Please try again." }
  }
}

/**
 * Save a project field (title or description) for a specific locale,
 * update the translations JSONB, and auto-translate the other language.
 */
export async function saveProjectTranslatedField(
  projectId: string,
  field: "title" | "description" | "seo_body",
  value: string,
  locale: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerActionSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated." }

  // Fetch existing translations
  const { data: proj } = await supabase
    .from("projects")
    .select("translations, title, description")
    .eq("id", projectId)
    .single()
  if (!proj) return { success: false, error: "Project not found." }

  const translations = (proj.translations as Record<string, any>) ?? {}
  if (!translations[locale]) translations[locale] = {}
  translations[locale][field] = value

  // Update the main column + translations. seo_body has no main column —
  // it lives only in the translations JSONB.
  const update: Record<string, any> = field === "seo_body"
    ? { translations }
    : { [field]: value, translations }
  await supabase.from("projects").update(update).eq("id", projectId)

  // Auto-translate to the other language in the background
  const otherLocale = locale === "nl" ? "en" : "nl"
  const otherLang = locale === "nl" ? "English" : "Dutch"

  if (value && process.env.ANTHROPIC_API_KEY) {
    try {
      const Anthropic = (await import("@anthropic-ai/sdk")).default
      const client = new Anthropic()
      const msg = await client.messages.create({
        model: "claude-haiku-4-5",
        // seo_body runs to ~200 words; titles/descriptions stay short.
        max_tokens: field === "seo_body" ? 1000 : 300,
        messages: [{
          role: "user",
          content: `Translate the following ${field === "title" ? "project title" : field === "seo_body" ? "project body text (keep the paragraph breaks)" : "project description"} to ${otherLang}. Keep the same tone and style. Return only the translated text, no quotes or labels.\n\n${value}`,
        }],
      })
      const translated = msg.content.find((b) => b.type === "text")?.text?.trim()
      if (translated) {
        if (!translations[otherLocale]) translations[otherLocale] = {}
        translations[otherLocale][field] = translated.slice(0, field === "seo_body" ? 2500 : 750)
        await supabase.from("projects").update({ translations }).eq("id", projectId)
      }
    } catch {
      // Translation failed — non-fatal, the other locale just won't update
    }
  }

  return { success: true }
}
