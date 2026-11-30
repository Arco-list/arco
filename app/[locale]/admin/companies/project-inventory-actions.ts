"use server"

import { revalidatePath } from "next/cache"
import { createServerActionSupabaseClient, createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { isAdminUser } from "@/lib/auth-utils"

/**
 * De admin-kant van het projecten-inventariseren (lib/company-projects,
 * migratie 380): inventarisatie starten, de gevonden projecten tonen, en de
 * keuze als importtaak op de achtergrond zetten. Zoals de collecties van een
 * merk (app/admin/brands/collection-actions).
 */

/** companies.country is vrije tekst ("Netherlands", "Nederland"): naar een ISO-code. */
const COUNTRY_CODES: Record<string, string> = {
  netherlands: "NL", "the netherlands": "NL", nederland: "NL", holland: "NL", nl: "NL",
  belgium: "BE", "belgië": "BE", belgie: "BE", be: "BE",
  germany: "DE", duitsland: "DE", deutschland: "DE", de: "DE",
  france: "FR", frankrijk: "FR", fr: "FR",
  "united kingdom": "GB", uk: "GB", gb: "GB", england: "GB", engeland: "GB",
  spain: "ES", spanje: "ES", es: "ES", italy: "IT", "italië": "IT", italie: "IT", it: "IT",
  switzerland: "CH", zwitserland: "CH", ch: "CH", austria: "AT", oostenrijk: "AT", at: "AT",
  portugal: "PT", pt: "PT", denmark: "DK", denemarken: "DK", dk: "DK", sweden: "SE", zweden: "SE", se: "SE",
  norway: "NO", noorwegen: "NO", no: "NO", luxembourg: "LU", luxemburg: "LU", lu: "LU",
  "united states": "US", usa: "US", us: "US",
}
const countryCode = (name: string | null | undefined) => (name ? COUNTRY_CODES[name.trim().toLowerCase()] ?? null : null)

async function requireAdmin(): Promise<{ userId: string } | { error: string }> {
  const supabase = await createServerActionSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "You must be signed in." }
  const { data: profile } = await supabase.from("profiles").select("user_types, admin_role").eq("id", user.id).maybeSingle()
  if (!isAdminUser(profile?.user_types, profile?.admin_role)) return { error: "Admin access required." }
  return { userId: user.id }
}

/** Inventarisatie starten; een bedrijf met een lopende inventarisatie slaat over. */
export async function startProjectInventory(companyId: string, pageUrl?: string | null): Promise<{ started: boolean } | { error: string }> {
  const guard = await requireAdmin()
  if ("error" in guard) return guard
  let page: string | null = null
  if (pageUrl?.trim()) {
    try { page = new URL(pageUrl.trim()).toString() } catch { return { error: "Please enter a valid URL (including https://)." } }
  }
  const sb = createServiceRoleSupabaseClient() as any
  const { data: active } = await sb.from("company_project_jobs").select("id").eq("company_id", companyId).eq("kind", "inventory").not("stage", "in", "(done,error)").limit(1)
  if (active?.length) return { started: false }
  const { error } = await sb.from("company_project_jobs").insert({
    company_id: companyId, kind: "inventory", stage: "queued", requested_by: guard.userId, state: page ? { pageUrl: page } : {},
  })
  if (error) return { error: error.message }
  revalidatePath("/admin/companies")
  return { started: true }
}

export type ProjectCandidate = {
  id: string
  title: string
  url: string
  imageUrl: string | null
  location: string | null
  /** Soort project: residential, een van de zes public projecttypes, of other (migratie 384). */
  kind: string | null
  /** Land als ISO-code (migratie 382). */
  country: string | null
  /** Buiten het land van het bedrijf; null als een van beide onbekend is. */
  abroad: boolean | null
  /** Het beeld: een foto, een render, of onbekend / nog niet bekeken (migratie 388). */
  imagery: "photo" | "render" | "unknown" | null
  /** found: nieuw · chosen: wacht op de import · imported · failed */
  status: "found" | "chosen" | "imported" | "failed"
  error: string | null
}

export async function listProjectCandidates(companyId: string): Promise<{ candidates: ProjectCandidate[] } | { error: string }> {
  const guard = await requireAdmin()
  if ("error" in guard) return guard
  const sb = createServiceRoleSupabaseClient() as any
  const [{ data }, { data: company }] = await Promise.all([
    sb.from("company_project_candidates")
      .select("id, title, url, image_url, source_image_url, location, kind, country, imagery, status, error")
      .eq("company_id", companyId).order("created_at"),
    sb.from("companies").select("country").eq("id", companyId).maybeSingle(),
  ])
  const home = countryCode(company?.country)
  return {
    candidates: ((data ?? []) as any[]).map((r) => ({
      id: r.id, title: r.title, url: r.url, imageUrl: r.image_url ?? r.source_image_url ?? null,
      location: r.location ?? null, kind: r.kind ?? null, country: r.country ?? null,
      abroad: home && r.country ? r.country !== home : null, imagery: r.imagery ?? null, status: r.status, error: r.error ?? null,
    })),
  }
}

/**
 * De gekozen projecten gaan de importrij in: één voor één door de gewone
 * projectimport, als concept ("In progress") met het bedrijf als eigenaar.
 * Mislukte kunnen opnieuw gekozen worden.
 */
export async function chooseProjectCandidates(companyId: string, candidateIds: string[]): Promise<{ queued: number } | { error: string }> {
  const guard = await requireAdmin()
  if ("error" in guard) return guard
  if (candidateIds.length === 0) return { queued: 0 }
  const sb = createServiceRoleSupabaseClient() as any
  const { data: rows, error } = await sb.from("company_project_candidates")
    .update({ status: "chosen", error: null })
    .eq("company_id", companyId).in("id", candidateIds).in("status", ["found", "failed"])
    // Renders niet (migratie 388): Arco toont gebouwd werk.
    .or("imagery.is.null,imagery.neq.render")
    .select("id")
  if (error) return { error: error.message }
  const ids = ((rows ?? []) as Array<{ id: string }>).map((r) => r.id)
  if (ids.length === 0) return { queued: 0 }
  const { error: jobError } = await sb.from("company_project_jobs").insert({
    company_id: companyId, kind: "import", stage: "queued", requested_by: guard.userId,
    progress_total: ids.length, state: { items: ids },
  })
  if (jobError) return { error: jobError.message }
  revalidatePath("/admin/companies")
  return { queued: ids.length }
}
