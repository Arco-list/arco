import "server-only"

import { logger } from "@/lib/logger"
import { geocodeCompanyLocation } from "@/lib/geocode-company"

/**
 * De fotograaf van een project: een fotografenbedrijf (categorie
 * photographer, audience pro) met een vermelding op het project. Gedeeld
 * door de fotograafcel op de bewerkpagina (met inlogcontrole) en de
 * projectimport (die de fotograaf van de pagina leest).
 *
 * Idempotent op (google_place_id, domain); een project heeft één fotograaf,
 * dus een nieuwe vervangt de vorige.
 */

export type PhotographerLookupInput = {
  /** Display name pulled from Google Places. Used for company.name. */
  name: string
  /** Google Places id for de-duplication and slug stability. */
  placeId: string | null
  /** Full formatted address from Google. Drives geocoding for the map. */
  formattedAddress: string | null
  city: string | null
  country: string | null
  stateRegion: string | null
  phone: string | null
  website: string | null
  /** Hostname only (no protocol, no www). Used for de-duplication. */
  domain: string | null
  /** When the user picked an existing Arco photographer from the
   *  search dropdown we already know the company_id — skip all
   *  de-dupe / create steps and link the existing row directly. */
  existingCompanyId?: string | null
}

export async function linkPhotographerToProject(serviceSupabase: any, projectId: string, input: PhotographerLookupInput): Promise<{ companyId: string } | { error: string }> {
  // Resolve photographer category id — slug='photographer' set in migration 145.
  const { data: photographerCat } = await serviceSupabase
    .from("categories")
    .select("id")
    .eq("slug", "photographer")
    .maybeSingle()

  if (!photographerCat?.id) {
    return { error: "Photographer category missing — run migration 145." }
  }
  const photographerCategoryId = photographerCat.id as string

  // De-dupe: google_place_id first (strongest signal), then domain.
  let companyId: string | null = null

  // User picked an existing Arco photographer from the dropdown —
  // skip all de-dupe / create steps and link the row directly. Trust
  // the caller's id but verify it points at a real photographer row
  // (audience='pro') so this can't be abused to link arbitrary
  // companies as photographer credits.
  if (input.existingCompanyId) {
    const { data: existing } = await serviceSupabase
      .from("companies")
      .select("id, audience")
      .eq("id", input.existingCompanyId)
      .maybeSingle()
    if (existing?.id && (existing as any).audience === "pro") {
      companyId = existing.id as string
    }
  }

  if (!companyId && input.placeId) {
    const { data: byPlace } = await serviceSupabase
      .from("companies")
      .select("id")
      .eq("google_place_id", input.placeId)
      .maybeSingle()
    if (byPlace?.id) companyId = byPlace.id as string
  }

  if (!companyId && input.domain) {
    const { data: byDomain } = await serviceSupabase
      .from("companies")
      .select("id")
      .ilike("domain", input.domain)
      .maybeSingle()
    if (byDomain?.id) companyId = byDomain.id as string
  }

  // Create company if no match.
  if (!companyId) {
    const baseSlug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      || `photographer-${Date.now()}`
    const slug = await uniqueCompanySlug(serviceSupabase, baseSlug)

    let latitude: number | null = null
    let longitude: number | null = null
    const geo = await geocodeCompanyLocation({
      address: input.formattedAddress,
      city: input.city,
      country: input.country,
    })
    if (geo) {
      latitude = geo.latitude
      longitude = geo.longitude
    }

    const contactEmail = input.domain ? `info@${input.domain}` : null

    // audience defaults to 'homeowner' but the BEFORE INSERT trigger
    // (trg_companies_sync_audience, migration 147) flips it to 'pro' once
    // it sees primary_service_id pointing at the photographer category.
    const { data: newCompany, error: insertError } = await serviceSupabase
      .from("companies")
      .insert({
        name: input.name,
        owner_id: null,
        website: input.website,
        domain: input.domain,
        email: contactEmail,
        phone: input.phone,
        address: input.formattedAddress,
        city: input.city,
        country: input.country || "Netherlands",
        state_region: input.stateRegion,
        google_place_id: input.placeId || null,
        latitude,
        longitude,
        is_verified: false,
        // "added" is the current catalogue-entry status ("unclaimed" is the
        // legacy pre-lifecycle name) — keeps photographer companies in the
        // same Added → Showcased → Listed flow as every other company.
        status: "added" as any,
        slug,
        primary_service_id: photographerCategoryId,
        services_offered: [photographerCategoryId],
      })
      .select("id")
      .single()

    if (insertError || !newCompany) {
      logger.db("insert", "companies", "Failed to create photographer company", { name: input.name }, insertError)
      return { error: insertError?.message || "Failed to create photographer." }
    }
    companyId = newCompany.id as string
  }

  // A project has one photographer, so adding one replaces the last.
  //
  // Which rows ARE the photographer credit is read off the category the
  // row carries, not off the credited company's audience. The audience
  // test used to stand in for it and got both ends wrong: a credit
  // pointing at a homeowner-facing company was never recognised as a
  // photographer credit, so it survived every later change — and the
  // same filter on the way in meant nothing ever cleared it either.
  const { data: photographerCredits } = await serviceSupabase
    .from("project_professionals")
    .select("id, company_id")
    .eq("project_id", projectId)
    .contains("invited_service_category_ids", [photographerCategoryId])

  const idsToRemove = (photographerCredits ?? [])
    .filter((row: any) => row.company_id !== companyId)
    .map((row: any) => row.id as string)

  if (idsToRemove.length > 0) {
    const { error: deleteError } = await serviceSupabase
      .from("project_professionals")
      .delete()
      .in("id", idsToRemove)
    if (deleteError) {
      logger.db("delete", "project_professionals", "Failed to clear prior photographer credit", { projectId }, deleteError)
      return { error: deleteError.message }
    }
  }

  // A company appears on a project once. If this one is already
  // credited — as the owner, or for some other trade — the photographer
  // work becomes another service on the row it already has, rather than
  // a second row carrying the same name. Crediting a company twice used
  // to be possible here and read, on every page that lists the team, as
  // two separate businesses.
  const { data: existingRow } = await serviceSupabase
    .from("project_professionals")
    .select("id, invited_service_category_ids")
    .eq("project_id", projectId)
    .eq("company_id", companyId)
    .maybeSingle()

  if (existingRow) {
    const current = ((existingRow as any).invited_service_category_ids ?? []) as string[]
    if (!current.includes(photographerCategoryId)) {
      const { error: mergeError } = await serviceSupabase
        .from("project_professionals")
        .update({ invited_service_category_ids: [...current, photographerCategoryId] } as any)
        .eq("id", (existingRow as any).id)
      if (mergeError) {
        logger.db("update", "project_professionals", "Failed to add photographer service", { projectId, companyId }, mergeError)
        return { error: mergeError.message }
      }
    }
  } else {
    const { error: linkError } = await serviceSupabase
      .from("project_professionals")
      .insert({
        project_id: projectId,
        company_id: companyId,
        professional_id: null,
        invited_email: "",
        invited_service_category_ids: [photographerCategoryId],
        status: "live_on_page" as any,
        is_project_owner: false,
      })
    if (linkError) {
      logger.db("insert", "project_professionals", "Failed to credit photographer", { projectId, companyId }, linkError)
      return { error: linkError.message }
    }
  }

  return { companyId: companyId as string }
}

async function uniqueCompanySlug(serviceSupabase: any, base: string): Promise<string> {
  // Slug collisions (same-named company already catalogued) get a
  // numeric suffix instead of crashing the insert on companies_slug_key.
  const { data: taken } = await serviceSupabase
    .from("companies")
    .select("slug")
    .like("slug", `${base}%`)
  const set = new Set((taken ?? []).map((r: { slug: string | null }) => r.slug))
  if (!set.has(base)) return base
  let n = 2
  while (set.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

/**
 * De fotograaf die de projectimport van de pagina las ("Fotografie: Ewout
 * Huibers", "Photography by …"). Eerst een fotograaf die al op Arco staat
 * (zelfde naam of domein), dan Google Places voor adres en website, anders
 * alleen de naam en de website van de pagina. Nooit het bedrijf zelf: wie
 * zijn eigen werk fotografeert krijgt geen tweede vermelding.
 */
export async function creditPhotographerByName(
  serviceSupabase: any,
  projectId: string,
  found: { name: string; website: string | null; ownerCompanyName?: string | null },
): Promise<{ companyId: string } | { error: string } | { skipped: string }> {
  const name = found.name.replace(/\s+/g, " ").trim().slice(0, 120)
  if (name.length < 3) return { skipped: "no name" }
  const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "")
  if (found.ownerCompanyName && norm(found.ownerCompanyName) === norm(name)) return { skipped: "photographed by the company itself" }

  let website = found.website
  let domain: string | null = null
  if (website) {
    try {
      const u = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`)
      website = u.toString()
      domain = u.hostname.replace(/^www\./, "").toLowerCase()
    } catch { website = null }
  }

  // 1. Al op Arco: een fotograaf met deze naam of dit domein.
  const { data: byName } = await serviceSupabase.from("companies").select("id").eq("audience", "pro").ilike("name", name).limit(1)
  if (byName?.[0]?.id) return linkPhotographerToProject(serviceSupabase, projectId, { name, placeId: null, formattedAddress: null, city: null, country: null, stateRegion: null, phone: null, website, domain, existingCompanyId: byName[0].id })

  // 2. Google Places voor adres en website (de sleutel moet de Places API
  //    vanaf de server toestaan; zo niet, dan alleen naam en website).
  let place: { placeId: string; formattedAddress: string | null; city: string | null; country: string | null; stateRegion: string | null; phone: string | null; website: string | null } | null = null
  const key = process.env.GOOGLE_MAPS_API_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
  if (key) {
    try {
      const search = await fetch(`https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(`${name} fotograaf`)}&key=${key}`).then((r) => r.json())
      const hit = Array.isArray(search?.results) ? search.results.find((r: any) => r?.name && (norm(r.name).includes(norm(name)) || norm(name).includes(norm(r.name)))) : null
      if (hit?.place_id) {
        const details = await fetch(`https://maps.googleapis.com/maps/api/place/details/json?place_id=${hit.place_id}&fields=formatted_address,address_components,website,formatted_phone_number&key=${key}`).then((r) => r.json())
        const d = details?.result ?? {}
        let city: string | null = null, country: string | null = null, stateRegion: string | null = null
        for (const c of d.address_components ?? []) {
          if (c.types?.includes("locality")) city = c.long_name
          if (c.types?.includes("country")) country = c.long_name
          if (c.types?.includes("administrative_area_level_1")) stateRegion = c.long_name
        }
        place = { placeId: hit.place_id, formattedAddress: d.formatted_address ?? hit.formatted_address ?? null, city, country, stateRegion, phone: d.formatted_phone_number ?? null, website: d.website ?? null }
      } else if (search?.status && search.status !== "OK" && search.status !== "ZERO_RESULTS") {
        logger.warn("Photographer place search unavailable", { status: search.status, message: search.error_message })
      }
    } catch (err) {
      logger.warn("Photographer place search failed", { message: (err as Error)?.message })
    }
  }
  if (!website && place?.website) {
    website = place.website
    try { domain = new URL(place.website).hostname.replace(/^www\./, "").toLowerCase() } catch { domain = null }
  }

  // 3. Koppelen; linkPhotographerToProject ontdubbelt nog op plaats en domein.
  return linkPhotographerToProject(serviceSupabase, projectId, {
    name,
    placeId: place?.placeId ?? null,
    formattedAddress: place?.formattedAddress ?? null,
    city: place?.city ?? null,
    country: place?.country ?? null,
    stateRegion: place?.stateRegion ?? null,
    phone: place?.phone ?? null,
    website,
    domain,
  })
}
