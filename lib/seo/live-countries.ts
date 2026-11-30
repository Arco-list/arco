import "server-only"

import { LIVE_COUNTRY_CODES, LIVE_COUNTRY_NAMES } from "@/lib/countries"

const liveName = (country: string | null | undefined) =>
  !country?.trim() || LIVE_COUNTRY_NAMES.some((n) => n.toLowerCase() === country.trim().toLowerCase())

/**
 * Welke live projecten NIET gevonden mogen worden (noindex, geen sitemap,
 * geen zoekresultaat, geen plek in de rijen op indexeerbare pagina's).
 *
 * Het BUREAU beslist: een project van een bureau uit een land dat niet live
 * is, is verborgen — ook als het project zelf in Nederland staat, want dat
 * bureau is nog niet gemaild. Een project in het buitenland van een
 * Nederlands bureau is gewoon zichtbaar. Zonder eigenaar beslist het land
 * van het project.
 */
export async function fetchHiddenProjectIds(supabase: any): Promise<Set<string>> {
  const [{ data: abroad }, { data: owners }] = await Promise.all([
    supabase.from("projects").select("id").eq("status", "published")
      .not("country_code", "in", `(${LIVE_COUNTRY_CODES.map((c) => `"${c}"`).join(",")})`).limit(10000),
    supabase.from("project_professionals")
      .select("project_id, companies!inner(country)")
      .eq("is_project_owner", true)
      .limit(20000),
  ])
  const ownerLive = new Map<string, boolean>()
  for (const r of (owners ?? []) as Array<{ project_id: string | null; companies: { country: string | null } | null }>) {
    if (r.project_id) ownerLive.set(r.project_id, liveName(r.companies?.country))
  }
  const hidden = new Set<string>()
  for (const [id, live] of ownerLive) if (!live) hidden.add(id)
  // Buitenlands project zonder eigenaar: het land van het project beslist.
  for (const r of (abroad ?? []) as Array<{ id: string }>) if (!ownerLive.has(r.id)) hidden.add(r.id)
  return hidden
}

/** Is dit ene project verborgen? Voor de metadata van de projectpagina. */
export async function isHiddenProject(supabase: any, projectId: string, countryCode: string | null | undefined): Promise<boolean> {
  const { data } = await supabase.from("project_professionals")
    .select("companies(country)").eq("project_id", projectId).eq("is_project_owner", true).maybeSingle()
  const company = (data as { companies?: { country?: string | null } | null } | null)?.companies
  if (company) return !liveName(company.country)
  return !LIVE_COUNTRY_CODES.includes((countryCode ?? "NL").toUpperCase())
}
