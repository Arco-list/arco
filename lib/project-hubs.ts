import { createPublicSupabaseClient } from "@/lib/supabase/server"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase/types"
import { canonicalizeScope, type ProjectScope } from "@/lib/project-translations"
import { PROVINCES, provinceKey, cityLabel } from "@/lib/provinces"
import { typeLabel, scopeLabel, scopeNoun, spaceNoun, SCOPE_NOUNS } from "@/lib/type-labels"
import { projectHubTitle, projectHubDescription, spaceHubTitle, spaceHubDescription } from "@/lib/seo/copy"

export { typeLabel }

export { PROVINCES }

/**
 * Programmatic SEO hub pages under /projects/{slug} — city hubs
 * ("Architectuur in Amsterdam") and scope hubs ("Renovatieprojecten in
 * Nederland"). Hubs only exist when they clear MIN_PROJECTS, so we never
 * mint thin pages; the set grows automatically with inventory.
 *
 * Hub slugs share the URL level with project detail slugs — the detail
 * route tries the project first and falls back to hub resolution, so a
 * project slug always wins a collision.
 *
 * SEO copy is inline (not messages/*.json) — same convention as the
 * discover page: the most search-sensitive strings live in one
 * reviewable place.
 */

export const MIN_HUB_PROJECTS = 3

/**
 * Ruimte-hubs op STADSNIVEAU liggen hoger dan de rest, en dat is geen
 * willekeur.
 *
 * Drie is een vloer voor "niet leeg". Voor een ruimte x stad is dat te
 * laag, want daar sta je in een commercieel zoekresultaat tegenover
 * partijen met honderden producten op één pagina: "keuken Amsterdam"
 * is van de keukenzaken. Op die drempel haalden 68 ruimte x stad-paren
 * het, maar slechts 22 kwamen boven de vijf uit — de rest balanceerde
 * precies op drie en had nooit iets te winnen.
 *
 * Op acht houdt vandaag alleen Amsterdam stand (keukens 34, badkamers
 * 23), en dat is de bedoeling: de set groeit mee met de voorraad, zoals
 * elke andere hub hier. Nationaal en per provincie blijft de gewone
 * drempel gelden — daar is de zoekvraag breder en de concurrentie
 * dunner.
 */
export const MIN_HUB_SPACE_CITY = 8

export type HubKind = "city" | "scope" | "type" | "type-city" | "type-province" | "scope-city" | "scope-province" | "province" | "space" | "space-city" | "space-province"

export type Hub = {
  kind: HubKind
  slug: string
  /** Display name: city name as stored ("Amsterdam") or scope/type key. */
  name: string
  count: number
  /** For city / type-city hubs: the exact address_city spellings covered. */
  cityNames?: string[]
  scope?: ProjectScope
  /** For type / type-city hubs: the project-type category slug, which
   *  doubles as the filter URL token ("villa", "apartment"). */
  typeValue?: string
  /** For type / type-city hubs: the category id behind typeValue. */
  categoryId?: string
  /** For city / type-province hubs: the province (address_region EN
   *  value) it belongs to. */
  region?: string
  /** Every spelling of `region` that actually occurs in the data.
   *
   *  address_region is supposed to hold the English name, and mostly
   *  does, but 4 published projects carry "Noord-Holland" /
   *  "Noord-Brabant". A province hub that queries one spelling leaves
   *  those out of its own page. Collected while aggregating rather than
   *  derived, so a spelling nobody anticipated still lands somewhere. */
  regionNames?: string[]
  /** For space hubs: the spaces.slug ("kitchen") behind the hub. The
   *  URL slug is the Dutch plural ("keukens"); this is the join key. */
  spaceValue?: string
  /** Ruimtehub in de redactionele selectie (SPACE_HUB_DEFS.featured). */
  featured?: boolean
  /** Ruimtehubs: de project-type categorieslugs die deze hub dragen,
   *  aflopend. Zie topTypesOf() voor wanneer er iets in staat. */
  topTypes?: string[]
}


export type HubProjectCard = {
  id: string
  slug: string | null
  title: string
  location: string | null
  projectType: string | null
  imageUrl: string | null
  translations: Record<string, unknown> | null
}

/**
 * De ruimtes die een hub verdienen.
 *
 * NIET elke rij uit `spaces` staat hier. 'other' is geen zoekvraag, en
 * 'hallway' ("hallen", "entrees") is er een die niemand zo stelt — die
 * twee zouden pagina's minten waar nooit iemand op landt. De rest staat
 * er wel, inclusief het grote 'exterior', en wordt verder gewoon door
 * de voorraaddrempel afgevangen.
 *
 * `space` is de spaces.slug (de join), `slug` het URL-deel. Dat laatste
 * is Nederlands voor beide locales, net als /projects/renovatie en
 * /projects/nieuwbouw: één hub, één adres.
 */
/** De ruimtehubs. `featured` is de redactionele selectie en volgorde
 *  voor het headermenu en de cirkels op de discover: wat je op Arco komt
 *  bekijken en wat deelprojecten kunnen dragen. Die hubs bestaan altijd,
 *  ook zonder foto's (Wellness en Tuinhuizen bij de start); de overige
 *  hubs bestaan als ze genoeg projecten hebben en zijn er voor zoeken
 *  en filteren. */
export const SPACE_HUB_DEFS: Array<{ space: string; slug: string; featured?: boolean }> = [
  { space: "kitchen", slug: "keukens", featured: true },
  { space: "bathroom", slug: "badkamers", featured: true },
  { space: "living", slug: "woonkamers", featured: true },
  { space: "bedroom", slug: "slaapkamers", featured: true },
  { space: "pool", slug: "zwembaden", featured: true },
  { space: "wellness", slug: "wellness", featured: true },
  { space: "garden", slug: "tuinen", featured: true },
  { space: "garden-house", slug: "tuinhuizen", featured: true },
  { space: "exterior", slug: "exterieur" },
  { space: "terrace", slug: "terrassen" },
  { space: "home-office", slug: "thuiskantoren" },
]

/** Localized "{Scope}projecten" nouns for combo H1s. */
const SCOPE_HUB_DEFS: Array<{ slug: string; scope: ProjectScope }> = [
  { slug: "renovatie", scope: "renovation" },
  { slug: "nieuwbouw", scope: "new_build" },
  { slug: "interieur", scope: "interior_design" },
]

export const HUB_COPY: Record<string, Record<"nl" | "en", { title: string; description: string; intro: string }>> = {
  renovatie: {
    nl: {
      title: "Renovatieprojecten in Nederland",
      description: "Bekijk gerealiseerde renovatieprojecten van Nederlandse architecten en interieurarchitecten op Arco — van monumentale villa's tot complete transformaties — met de studio's erachter en hun contactgegevens.",
      intro: "Gerealiseerde renovaties van Nederlandse studio's — van monumentale villa's tot complete transformaties.",
    },
    en: {
      title: "Renovation projects in the Netherlands",
      description: "Browse completed renovation projects by Dutch architects and interior designers on Arco — from listed villas to full transformations — with the studios behind them and how to reach them.",
      intro: "Completed renovations by Dutch studios — from listed villas to full transformations.",
    },
  },
  nieuwbouw: {
    nl: {
      title: "Nieuwbouwprojecten in Nederland",
      description: "Bekijk gerealiseerde nieuwbouwprojecten van Nederlandse architecten op Arco — villa's, woningen en bijzondere opdrachten — met de studio's die ze ontwierpen en hun contactgegevens.",
      intro: "Nieuwbouw van Nederlandse architecten — villa's, woningen en bijzondere opdrachten.",
    },
    en: {
      title: "New-build projects in the Netherlands",
      description: "Browse completed new-build projects by Dutch architects on Arco — villas, homes and one-off commissions — with the studios that designed them and how to reach them.",
      intro: "New builds by Dutch architects — villas, homes and one-off commissions.",
    },
  },
  interieur: {
    nl: {
      title: "Interieurprojecten in Nederland",
      description: "Bekijk gerealiseerde interieurprojecten van Nederlandse ontwerpers op Arco — woningen, werkplekken en alles daartussen — met de studio's erachter en hun contactgegevens.",
      intro: "Interieurontwerp van Nederlandse studio's — woningen, werkplekken en alles daartussen.",
    },
    en: {
      title: "Interior design projects in the Netherlands",
      description: "Browse completed interior design projects by Dutch designers on Arco — homes, workplaces and everything in between — with the studios behind them and how to reach them.",
      intro: "Interior design by Dutch studios — homes, workplaces and everything in between.",
    },
  },
}

/** Display labels for building_type values. Fallback: capitalized value. */

export type HubCopy = {
  /** Visible page title — clean UX label ("Projecten in Amsterdam"). */
  h1: string
  /** <title> — search-phrase oriented, may differ from the H1. */
  metaTitle: string
  description: string
  intro: string
  /** Leaf label for the breadcrumb. */
  crumb: string
}

/** Unified copy for any hub kind. */
export function hubCopy(hub: Hub, locale: string): HubCopy {
  const nl = locale === "nl"
  if (hub.kind === "city") {
    const name = cityLabel(hub.name, locale)
    return {
      // "Architectuurprojecten", niet "Projecten": dezelfde default als
      // de discover-kop. De CLIENT bouwt deze kop opnieuw zodra er een
      // filter staat — en op een stadshub staat er altijd een — dus
      // twee verschillende woorden hier is één kop die bij hydratatie
      // verspringt.
      h1: nl ? `Architectuurprojecten in ${name}` : `Architecture projects in ${name}`,
      // "Gerealiseerde" vooraan, want de titel had bijna dezelfde vorm
      // als /projects erboven en de twee concurreerden om dezelfde
      // zoekvraag. Het woord draagt bovendien meteen de claim.
      metaTitle: projectHubTitle(locale, { what: nl ? "architectuurprojecten" : "architecture projects", place: name }),
      description: projectHubDescription(locale, {
        count: hub.count,
        what: nl ? "projecten" : "projects",
        place: name,
      }),
      intro: nl
        ? `Gerealiseerde projecten in ${name}, van de architecten en ontwerpers die ze maakten.`
        : `Completed projects in ${name}, by the architects and designers who made them.`,
      crumb: name,
    }
  }
  if (hub.kind === "scope") {
    const c = HUB_COPY[hub.slug]?.[nl ? "nl" : "en"] ?? HUB_COPY[hub.slug]?.nl
    const shortCrumb = hub.scope ? scopeLabel(hub.scope, locale) : c.title
    return { h1: c.title, metaTitle: c.title, description: c.description, intro: c.intro, crumb: shortCrumb }
  }
  if (hub.kind === "province") {
    const prov = PROVINCES[hub.name]
    const label = prov ? (nl ? prov.nl : prov.en) : hub.name
    return {
      h1: nl ? `Architectuurprojecten in ${label}` : `Architecture projects in ${label}`,
      metaTitle: projectHubTitle(locale, { what: nl ? "architectuurprojecten" : "architecture projects", place: label }),
      description: projectHubDescription(locale, {
        count: hub.count,
        what: nl ? "projecten" : "projects",
        place: label,
      }),
      intro: nl
        ? `Gerealiseerde projecten in ${label}, van de architecten en ontwerpers die ze maakten.`
        : `Completed projects in ${label}, by the architects and designers who made them.`,
      crumb: label,
    }
  }
  if (hub.kind === "scope-city" || hub.kind === "scope-province") {
    const noun = SCOPE_NOUNS[hub.scope ?? ""]?.[nl ? "nl" : "en"] ?? (nl ? "Projecten" : "Projects")
    const where = hub.kind === "scope-city"
      ? cityLabel(hub.name, locale)
      : (PROVINCES[hub.name] ? (nl ? PROVINCES[hub.name].nl : PROVINCES[hub.name].en) : hub.name)
    const title = `${noun} in ${where}`
    return {
      h1: title,
      metaTitle: projectHubTitle(locale, { what: noun.toLowerCase(), place: where }),
      description: projectHubDescription(locale, {
        count: hub.count,
        what: noun.toLowerCase(),
        place: where,
      }),
      intro: nl
        ? `${noun} in ${where}, van de studio's die ze maakten.`
        : `${noun} in ${where}, by the studios that made them.`,
      crumb: hub.scope ? scopeLabel(hub.scope, locale) : title,
    }
  }
  if (hub.kind === "space" || hub.kind === "space-city" || hub.kind === "space-province") {
    const noun = hub.spaceValue ? spaceNoun(hub.spaceValue, locale) : hub.slug
    const where =
      hub.kind === "space-city"
        ? cityLabel(hub.name, locale)
        : hub.kind === "space-province"
          ? (PROVINCES[hub.name] ? (nl ? PROVINCES[hub.name].nl : PROVINCES[hub.name].en) : hub.name)
          : (nl ? "Nederland" : "the Netherlands")
    // H1 schoon, <title> op de zoekvraag — dezelfde splitsing als de
    // stad- en provinciehubs hierboven. "Keukens in Amsterdam" komt
    // uit in een resultaat dat van de keukenzaken is; "Gerealiseerde
    // keukens in Amsterdam" staat in de baan die Arco wél kan winnen,
    // en dekt bovendien wat de pagina toont.
    return {
      h1: `${noun} in ${where}`,
      metaTitle: spaceHubTitle(locale, { room: noun.toLowerCase(), place: where }),
      description: spaceHubDescription(locale, {
        count: hub.count,
        room: noun.toLowerCase(),
        place: where,
        // Kleine letter, want de lijst staat midden in de zin.
        topTypes: (hub.topTypes ?? []).map((t) => typeLabel(t, locale).toLowerCase()),
      }),
      intro: nl
        ? `Gerealiseerde ${noun.toLowerCase()} in ${where}, van de architecten, ontwerpers en makers die ze maakten.`
        : `Built ${noun.toLowerCase()} in ${where}, by the architects, designers and makers behind them.`,
      crumb: noun,
    }
  }
  const label = typeLabel(hub.typeValue ?? hub.slug, locale)
  const where =
    hub.kind === "type-city"
      ? cityLabel(hub.name, locale)
      : hub.kind === "type-province"
        ? (PROVINCES[hub.name] ? (nl ? PROVINCES[hub.name].nl : PROVINCES[hub.name].en) : hub.name)
        : (nl ? "Nederland" : "the Netherlands")
  return {
    h1: `${label} in ${where}`,
    metaTitle: projectHubTitle(locale, { what: label.toLowerCase(), place: where }),
    description: projectHubDescription(locale, {
      count: hub.count,
      what: label.toLowerCase(),
      place: where,
    }),
    intro: nl
      ? `${label} in ${where}, van de architecten en ontwerpers die ze maakten.`
      : `${label} in ${where}, by the architects and designers who made them.`,
    crumb: label,
  }
}

export function cityHubCopy(city: string, locale: string): { title: string; description: string; intro: string } {
  if (locale === "nl") {
    return {
      title: `Architectuur in ${city}`,
      description: `Bekijk gerealiseerde architectuur- en interieurprojecten in ${city} op Arco — van villa's tot interieurs — met de studio's die ze maakten en hun contactgegevens.`,
      intro: `Gerealiseerde projecten in ${city}, van de architecten en ontwerpers die ze maakten.`,
    }
  }
  return {
    title: `Architecture in ${city}`,
    description: `Browse completed architecture and interior projects in ${city} on Arco — from villas to interiors — with the studios that made them and how to reach them.`,
    intro: `Completed projects in ${city}, by the architects and designers who made them.`,
  }
}

export function citySlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** address_city values that aren't cities — junk data that would mint
 *  nonsense hubs ("Architectuur in Netherlands"). */
export const CITY_DENYLIST = new Set([
  "netherlands", "nederland", "the-netherlands", "holland",
  // Province names filled into address_city by imports — they'd show as
  // bogus city chips and collide with province hub slugs.
  "noord-holland", "north-holland", "zuid-holland", "south-holland",
  "noord-brabant", "north-brabant", "gelderland-provincie",
])

type ProjectRowLite = { id: string; address_city: string | null; address_region: string | null; project_type: string | null; project_type_category_id: string | null }

/**
 * Elke ruimte-rij van elk gepubliceerd project, in pagina's van duizend.
 *
 * PostgREST kapt een antwoord standaard op 1000 rijen af en zegt daar
 * niets over — geen fout, geen vlag, gewoon een kortere lijst. Er staan
 * er vandaag 1.716, dus één vraag zonder range() leverde 58% van de
 * ruimtes op en daarmee te lage tellingen, en te lage tellingen laten
 * een hub net onder zijn drempel blijven. Precies het soort fout dat
 * niemand opmerkt, want er komt een plausibel getal uit.
 *
 * Geordend op de primaire sleutel, niet op project_id: bij offset-
 * paginering met een niet-unieke sortering kan dezelfde rij twee keer
 * langskomen en een andere helemaal niet.
 *
 * Het inner-join-filter in plaats van een .in() op alle project-ids:
 * die lijst groeit met de voorraad mee en een URL heeft een lengte.
 */
async function fetchSpaceRows(
  supabase: SupabaseClient<Database>,
): Promise<Array<Record<string, unknown>>> {
  const PAGE = 1000
  const out: Array<Record<string, unknown>> = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("project_features")
      .select("project_id, spaces!inner(slug), projects!inner(status, slug), project_photos!project_photos_feature_id_fkey(id)")
      .eq("projects.status", "published")
      .eq("projects.sector" as never, "residential")
      .not("projects.slug", "is", null)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error || !data || data.length === 0) break
    out.push(...(data as unknown as Array<Record<string, unknown>>))
    if (data.length < PAGE) break
  }
  return out
}

/** All qualifying hubs, computed from published projects.
 *
 *  `client` is for callers that must stay free of cookies() — the nav
 *  menu builds inside unstable_cache and passes a service-role client.
 *  Everything counted here is public (published projects), so the
 *  cookie-bound client adds nothing but the cookie dependency. */
export async function getHubs(
  client?: SupabaseClient<Database>,
): Promise<{ cities: Hub[]; scopes: Hub[]; types: Hub[]; combos: Hub[]; provinces: Hub[]; spaces: Hub[] }> {
  const supabase = client ?? createPublicSupabaseClient()
  const [{ data }, { data: cats }, feats] = await Promise.all([
    supabase
      .from("projects")
      .select("id, address_city, address_region, project_type, project_type_category_id, kind, primary_space:spaces!projects_primary_space_id_fkey(slug)")
      .eq("status", "published")
      // De hubs zijn woonpagina's (migratie 384).
      .eq("sector" as never, "residential")
      .not("slug", "is", null),
    supabase
      .from("categories")
      .select("id, slug")
      .eq("category_type", "Project")
      // De woon-hubs: geen public types (migratie 383).
      .in("sector" as never, ["residential", "both"])
      .is("parent_id", null),
    fetchSpaceRows(supabase),
  ])
  const rows = (data ?? []) as ProjectRowLite[]

  // project_id → verzameling spaces.slug. Een project heeft per ruimte
  // meerdere features (keuken + kookeiland); de set telt elk project
  // één keer per ruimte.
  const spacesByProject = new Map<string, Set<string>>()
  for (const f of feats) {
    const pid = f.project_id as string | null
    const rel = f.spaces as { slug?: string } | Array<{ slug?: string }> | null
    const slug = (Array.isArray(rel) ? rel[0]?.slug : rel?.slug) ?? null
    if (!pid || !slug) continue
    // Zonder foto telt de ruimte niet mee. Dit is geen extra strengheid
    // maar gelijkschakeling: het ruimtefilter in de feed selecteert
    // projecten met een FOTO in die ruimte, dus een teller die alleen
    // naar de feature kijkt belooft meer dan de pagina toont — 181
    // keukens in de description, 176 kaarten in de grid. En een keuken
    // die je niet kunt zien is op een hub over keukens ook niets waard.
    const photos = f.project_photos as Array<unknown> | null
    if (!Array.isArray(photos) || photos.length === 0) continue
    const set = spacesByProject.get(pid) ?? new Set<string>()
    set.add(slug)
    spacesByProject.set(pid, set)
  }
  // Een deelproject telt ook mee in de ruimte die het IS
  // (primary_space_id), los van zijn fototags — gelijk aan het
  // ruimtefilter in de feed en aan getHubProjects.
  for (const row of rows as Array<ProjectRowLite & { kind?: string | null; primary_space?: { slug?: string | null } | Array<{ slug?: string | null }> | null }>) {
    if (row.kind !== "partial") continue
    const rel = row.primary_space
    const slug = (Array.isArray(rel) ? rel[0]?.slug : rel?.slug) ?? null
    if (!slug) continue
    const set = spacesByProject.get(row.id) ?? new Set<string>()
    set.add(slug)
    spacesByProject.set(row.id, set)
  }
  const spaceDefBySpace = new Map(SPACE_HUB_DEFS.map((d) => [d.space, d]))
  // Type axis = the project-type CATEGORY taxonomy (what the Type filter
  // uses), keyed by category slug so hub slugs match filter URL tokens.
  const catSlugById = new Map<string, string>()
  const catIdBySlug = new Map<string, string>()
  for (const c of cats ?? []) {
    if (c.id && c.slug) { catSlugById.set(c.id, c.slug); catIdBySlug.set(c.slug, c.id) }
  }

  const cityAgg = new Map<string, { name: string; count: number; names: Set<string>; regions: Map<string, number> }>()
  const provinceAgg = new Map<string, { count: number; names: Set<string> }>()
  const scopeCounts = new Map<ProjectScope, number>()
  const typeCounts = new Map<string, number>()
  const comboAgg = new Map<string, { typeValue: string; city: string; count: number; names: Set<string> }>()
  const provinceComboAgg = new Map<string, { typeValue: string; region: string; count: number; names: Set<string> }>()
  const scopeCityAgg = new Map<string, { scope: ProjectScope; city: string; count: number; names: Set<string> }>()
  const scopeProvinceAgg = new Map<string, { scope: ProjectScope; region: string; count: number; names: Set<string> }>()
  const spaceAgg = new Map<string, { space: string; count: number; types: Map<string, number> }>()
  const spaceCityAgg = new Map<string, { space: string; city: string; count: number; names: Set<string>; types: Map<string, number> }>()
  const spaceProvinceAgg = new Map<string, { space: string; region: string; count: number; names: Set<string>; types: Map<string, number> }>()
  /** Canonieke provincie → elke schrijfwijze waarin hij echt voorkomt. */
  const provinceSpellings = new Map<string, Set<string>>()
  const scopeSlugOf = new Map(SCOPE_HUB_DEFS.map((d) => [d.scope, d.slug]))
  for (const row of rows) {
    const city = row.address_city?.trim()
    const cSlug = city ? citySlug(city) : ""
    const cityOk = Boolean(cSlug && !CITY_DENYLIST.has(cSlug))
    // address_region HOORT de Engelse naam te zijn en is dat meestal,
    // maar niet altijd: "Noord-Holland" en "Noord-Brabant" staan er ook
    // in. Een directe PROVINCES[...]-lookup liet die rijen uit elke
    // provinciehub vallen; provinceKey() kent alle drie de spellingen.
    const regionRaw = row.address_region?.trim() || null
    const regionKey = provinceKey(regionRaw)
    if (regionKey && regionRaw) {
      const seen = provinceSpellings.get(regionKey) ?? new Set<string>()
      seen.add(regionRaw)
      provinceSpellings.set(regionKey, seen)
    }
    if (city && cityOk) {
      const entry = cityAgg.get(cSlug) ?? { name: city, count: 0, names: new Set<string>(), regions: new Map<string, number>() }
      entry.count += 1
      entry.names.add(city)
      if (regionKey) entry.regions.set(regionKey, (entry.regions.get(regionKey) ?? 0) + 1)
      cityAgg.set(cSlug, entry)
    }
    // Province counts include city-less rows (privacy-vague locations) —
    // the hub query matches on address_region, so they're real inventory.
    if (regionKey) {
      const pEntry = provinceAgg.get(regionKey) ?? { count: 0, names: new Set<string>() }
      pEntry.count += 1
      if (city && cityOk) pEntry.names.add(city)
      provinceAgg.set(regionKey, pEntry)
    }
    const scope = canonicalizeScope(row.project_type)
    if (scope) {
      scopeCounts.set(scope, (scopeCounts.get(scope) ?? 0) + 1)
      const sSlug = scopeSlugOf.get(scope)
      if (sSlug && city && cityOk) {
        const key = `${cSlug}/${sSlug}`
        const entry = scopeCityAgg.get(key) ?? { scope, city, count: 0, names: new Set<string>() }
        entry.count += 1
        entry.names.add(city)
        scopeCityAgg.set(key, entry)
      }
      // Buiten de stad-tak: een provinciehub telt stadloze rijen mee,
      // want zijn eigen pagina haalt ze op address_region alsnog op.
      // Binnen die tak genest telde de hub minder dan hij toont, en dat
      // getal staat in de meta-description.
      if (sSlug && regionKey) {
        const pKey = `${PROVINCES[regionKey].slug}/${sSlug}`
        const pEntry = scopeProvinceAgg.get(pKey) ?? { scope, region: regionKey, count: 0, names: new Set<string>() }
        pEntry.count += 1
        if (city && cityOk) pEntry.names.add(city)
        scopeProvinceAgg.set(pKey, pEntry)
      }
    }
    const typeValue = row.project_type_category_id ? catSlugById.get(row.project_type_category_id) : undefined
    if (typeValue) {
      typeCounts.set(typeValue, (typeCounts.get(typeValue) ?? 0) + 1)
      if (city && cityOk) {
        // Nested combo slug: /projects/{geo}/{type}
        const key = `${cSlug}/${typeValue}`
        const entry = comboAgg.get(key) ?? { typeValue, city, count: 0, names: new Set<string>() }
        entry.count += 1
        entry.names.add(city)
        comboAgg.set(key, entry)
      }
      if (regionKey) {
        const key = `${PROVINCES[regionKey].slug}/${typeValue}`
        const entry = provinceComboAgg.get(key) ?? { typeValue, region: regionKey, count: 0, names: new Set<string>() }
        entry.count += 1
        if (city && cityOk) entry.names.add(city)
        provinceComboAgg.set(key, entry)
      }
    }
    // Ruimtes. Eén project telt mee in elke ruimte die het heeft — een
    // villa met keuken en badkamer staat in beide hubs, net zoals hij
    // in beide filters staat.
    for (const spaceSlug of spacesByProject.get(row.id) ?? []) {
      const def = spaceDefBySpace.get(spaceSlug)
      if (!def) continue
      // Waar zit deze ruimte in? Dat is de zin die de ruimtehub
      // onderscheidt van een keukenzaak, dus hij wordt hier geteld —
      // in dezelfde pass, zonder extra query.
      const bump = (m: Map<string, number>) => { if (typeValue) m.set(typeValue, (m.get(typeValue) ?? 0) + 1) }
      const nat = spaceAgg.get(def.space) ?? { space: def.space, count: 0, types: new Map<string, number>() }
      nat.count += 1
      bump(nat.types)
      spaceAgg.set(def.space, nat)
      if (city && cityOk) {
        const key = `${cSlug}/${def.slug}`
        const entry = spaceCityAgg.get(key) ?? { space: def.space, city, count: 0, names: new Set<string>(), types: new Map<string, number>() }
        entry.count += 1
        entry.names.add(city)
        bump(entry.types)
        spaceCityAgg.set(key, entry)
      }
      if (regionKey) {
        const key = `${PROVINCES[regionKey].slug}/${def.slug}`
        const entry = spaceProvinceAgg.get(key) ?? { space: def.space, region: regionKey, count: 0, names: new Set<string>(), types: new Map<string, number>() }
        entry.count += 1
        if (city && cityOk) entry.names.add(city)
        bump(entry.types)
        spaceProvinceAgg.set(key, entry)
      }
    }
  }
  const spellingsOf = (regionKey: string): string[] => Array.from(provinceSpellings.get(regionKey) ?? [regionKey])

  /**
   * De typen die een ruimtehub echt dragen, hoogstens drie.
   *
   * Twee drempels, allebei tegen een lijst die meer belooft dan hij
   * waarmaakt. ABSOLUUT twee: één project is geen soort, en "in
   * villa's en tuinhuizen" waar dat tuinhuis in enkelvoud bestaat
   * leest als dekking die er niet is. RELATIEF een tiende: bij de
   * zwembaden staat 84% in een villa en bungalows, boerderijen en
   * uitbouwen hebben er elk één — die staart noemen maakt de zin
   * langer en vager tegelijk.
   *
   * Onder de twee overgebleven typen geen lijst: "in villa's." is geen
   * opsomming maar een losse mededeling, en de zin zonder lijst is nog
   * altijd waar.
   */
  const topTypesOf = (types: Map<string, number>, total: number): string[] => {
    const floor = Math.max(2, Math.ceil(total * 0.1))
    const kept = Array.from(types.entries())
      .filter(([, n]) => n >= floor)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([slug]) => slug)
    return kept.length >= 2 ? kept : []
  }

  const cities: Hub[] = Array.from(cityAgg.entries())
    .filter(([, v]) => v.count >= MIN_HUB_PROJECTS)
    .map(([slug, v]) => ({
      kind: "city" as const,
      slug,
      name: v.name,
      count: v.count,
      cityNames: Array.from(v.names),
      region: Array.from(v.regions.entries()).sort((a, b) => b[1] - a[1])[0]?.[0],
    }))
    .sort((a, b) => b.count - a.count)

  const provinces: Hub[] = Array.from(provinceAgg.entries())
    .filter(([, v]) => v.count >= MIN_HUB_PROJECTS)
    .map(([regionName, v]) => ({
      kind: "province" as const,
      slug: PROVINCES[regionName].slug,
      name: regionName,
      count: v.count,
      cityNames: Array.from(v.names),
      region: regionName,
      regionNames: spellingsOf(regionName),
    }))
    .sort((a, b) => b.count - a.count)

  const scopes: Hub[] = SCOPE_HUB_DEFS
    .map((def) => ({
      kind: "scope" as const,
      slug: def.slug,
      name: def.slug,
      scope: def.scope,
      count: scopeCounts.get(def.scope) ?? 0,
    }))
    .filter((h) => h.count >= MIN_HUB_PROJECTS)

  const types: Hub[] = Array.from(typeCounts.entries())
    .filter(([, count]) => count >= MIN_HUB_PROJECTS)
    .map(([typeValue, count]) => ({ kind: "type" as const, slug: typeValue, name: typeValue, count, typeValue, categoryId: catIdBySlug.get(typeValue) }))
    .sort((a, b) => b.count - a.count)

  // Nested combo slugs (/projects/amsterdam/villa,
  // /projects/noord-holland/villa) — geo first, type as leaf, matching
  // the breadcrumb spine. Served by the [slug]/[sub] route.
  const combos: Hub[] = [
    ...Array.from(comboAgg.entries())
      .filter(([, v]) => v.count >= MIN_HUB_PROJECTS)
      .map(([slug, v]) => ({
        kind: "type-city" as const,
        slug,
        name: v.city,
        count: v.count,
        cityNames: Array.from(v.names),
        typeValue: v.typeValue,
        categoryId: catIdBySlug.get(v.typeValue),
      })),
    ...Array.from(provinceComboAgg.entries())
      .filter(([, v]) => v.count >= MIN_HUB_PROJECTS)
      .map(([slug, v]) => ({
        kind: "type-province" as const,
        slug,
        name: v.region,
        count: v.count,
        cityNames: Array.from(v.names),
        typeValue: v.typeValue,
        categoryId: catIdBySlug.get(v.typeValue),
        region: v.region,
        regionNames: spellingsOf(v.region),
      })),
    ...Array.from(scopeCityAgg.entries())
      .filter(([, v]) => v.count >= MIN_HUB_PROJECTS)
      .map(([slug, v]) => ({
        kind: "scope-city" as const,
        slug,
        name: v.city,
        count: v.count,
        cityNames: Array.from(v.names),
        scope: v.scope,
      })),
    ...Array.from(scopeProvinceAgg.entries())
      .filter(([, v]) => v.count >= MIN_HUB_PROJECTS)
      .map(([slug, v]) => ({
        kind: "scope-province" as const,
        slug,
        name: v.region,
        count: v.count,
        cityNames: Array.from(v.names),
        scope: v.scope,
        region: v.region,
        regionNames: spellingsOf(v.region),
      })),
    // Ruimte x geo. De stadsvariant heeft zijn eigen, hogere drempel
    // (zie MIN_HUB_SPACE_CITY); de provincievariant niet.
    ...Array.from(spaceCityAgg.entries())
      .filter(([, v]) => v.count >= MIN_HUB_SPACE_CITY)
      .map(([slug, v]) => ({
        kind: "space-city" as const,
        slug,
        name: v.city,
        count: v.count,
        cityNames: Array.from(v.names),
        spaceValue: v.space,
        topTypes: topTypesOf(v.types, v.count),
      })),
    ...Array.from(spaceProvinceAgg.entries())
      .filter(([, v]) => v.count >= MIN_HUB_PROJECTS)
      .map(([slug, v]) => ({
        kind: "space-province" as const,
        slug,
        name: v.region,
        count: v.count,
        cityNames: Array.from(v.names),
        spaceValue: v.space,
        region: v.region,
        regionNames: spellingsOf(v.region),
        topTypes: topTypesOf(v.types, v.count),
      })),
  ].sort((a, b) => b.count - a.count)

  // Landelijke ruimte-hubs (/projects/keukens). Volgorde uit
  // SPACE_HUB_DEFS, niet op aantal: die lijst is redactioneel gekozen.
  const spaces: Hub[] = SPACE_HUB_DEFS
    .map((def) => ({
      kind: "space" as const,
      slug: def.slug,
      name: def.slug,
      count: spaceAgg.get(def.space)?.count ?? 0,
      spaceValue: def.space,
      featured: def.featured === true,
      topTypes: topTypesOf(spaceAgg.get(def.space)?.types ?? new Map(), spaceAgg.get(def.space)?.count ?? 0),
    }))
    // De redactionele hubs bestaan altijd; de rest pas met genoeg projecten.
    .filter((h) => h.featured || h.count >= MIN_HUB_PROJECTS)

  return { cities, scopes, types, combos, provinces, spaces }
}

export async function resolveHub(slug: string): Promise<Hub | null> {
  const { cities, scopes, types, combos, provinces, spaces } = await getHubs()
  return (
    cities.find((h) => h.slug === slug) ??
    scopes.find((h) => h.slug === slug) ??
    types.find((h) => h.slug === slug) ??
    combos.find((h) => h.slug === slug) ??
    provinces.find((h) => h.slug === slug) ??
    spaces.find((h) => h.slug === slug) ??
    null
  )
}

/** Projects for a hub, with primary photos, ready for the card grid. */
export async function getHubProjects(hub: Hub): Promise<HubProjectCard[]> {
  const supabase = createPublicSupabaseClient()
  let q = supabase
    .from("projects")
    .select("id, slug, title, translations, address_city, project_type")
    .eq("status", "published")
    .eq("sector" as never, "residential")
    .not("slug", "is", null)
    .order("published_at", { ascending: false, nullsFirst: false })
  if ((hub.kind === "province" || hub.kind === "type-province" || hub.kind === "scope-province" || hub.kind === "space-province") && hub.region) {
    // Province hubs match on the region column, NOT the member-city list:
    // projects with a region but no city (privacy-vague locations like
    // "'t Gooi") belong to the province hub too.
    //
    // in() over elke schrijfwijze, niet eq() op één: anders mist de
    // pagina van Noord-Holland de projecten die daar met de Nederlandse
    // naam in staan — terwijl de teller ze wél meerekent.
    q = q.in("address_region", hub.regionNames?.length ? hub.regionNames : [hub.region])
  } else if (hub.kind !== "scope" && hub.kind !== "type" && hub.kind !== "space" && hub.cityNames?.length) {
    q = q.in("address_city", hub.cityNames)
  }
  if ((hub.kind === "type" || hub.kind === "type-city" || hub.kind === "type-province") && hub.categoryId) {
    q = q.eq("project_type_category_id", hub.categoryId)
  }
  if ((hub.kind === "space" || hub.kind === "space-city" || hub.kind === "space-province") && hub.spaceValue) {
    // Welke projecten hebben deze ruimte? Eén extra vraag, want het
    // staat in project_features en niet op het project zelf. Ook hier
    // gepagineerd — zie fetchSpaceRows: de grootste ruimte zit nu op
    // 220 rijen, maar de afkapgrens van duizend meldt zich niet.
    const ids: string[] = []
    const seen = new Set<string>()
    const PAGE = 1000
    for (let from = 0; ; from += PAGE) {
      const { data: feats, error } = await supabase
        .from("project_features")
        .select("project_id, spaces!inner(slug), project_photos!project_photos_feature_id_fkey(id)")
        .eq("spaces.slug", hub.spaceValue)
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1)
      if (error || !feats || feats.length === 0) break
      for (const f of feats as unknown as Array<{ project_id: string | null; project_photos?: Array<unknown> | null }>) {
        // Foto verplicht — zie de telling in getHubs: server en client
        // moeten dezelfde verzameling projecten bedoelen.
        if (!Array.isArray(f.project_photos) || f.project_photos.length === 0) continue
        if (f.project_id && !seen.has(f.project_id)) { seen.add(f.project_id); ids.push(f.project_id) }
      }
      if (feats.length < PAGE) break
    }
    // Plus de deelprojecten die deze ruimte ZIJN (primary_space_id),
    // ook zonder foto onder die ruimte — zie getHubs en het ruimtefilter.
    const { data: partials } = await supabase
      .from("projects")
      .select("id, primary_space:spaces!projects_primary_space_id_fkey!inner(slug)")
      .eq("kind", "partial")
      .eq("status", "published")
      .eq("sector" as never, "residential")
      .eq("primary_space.slug", hub.spaceValue)
    for (const p of (partials ?? []) as Array<{ id: string }>) {
      if (!seen.has(p.id)) { seen.add(p.id); ids.push(p.id) }
    }
    if (ids.length === 0) return []
    q = q.in("id", ids)
  }
  const { data } = await q
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let rows = (data ?? []) as any[]
  if ((hub.kind === "scope" || hub.kind === "scope-city" || hub.kind === "scope-province") && hub.scope) {
    rows = rows.filter((r) => canonicalizeScope(r.project_type) === hub.scope)
  }

  const ids = rows.map((r) => r.id)
  const photoByProject = new Map<string, string>()
  if (ids.length > 0) {
    const { data: photos } = await supabase
      .from("project_photos")
      .select("project_id, url, is_primary, order_index")
      .in("project_id", ids)
      .order("is_primary", { ascending: false })
      .order("order_index", { ascending: true })
    for (const p of photos ?? []) {
      if (p.project_id && p.url && !photoByProject.has(p.project_id)) {
        photoByProject.set(p.project_id, p.url)
      }
    }
  }

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    location: r.address_city ?? null,
    projectType: r.project_type ?? null,
    imageUrl: photoByProject.get(r.id) ?? null,
    translations: r.translations ?? null,
  }))
}
