/**
 * Get a locale-aware project field (title or description) from translations JSONB.
 * Falls back to the main column value if no translation exists.
 */
export function getProjectTranslation(
  // translations is the raw Supabase Json column — typed loose so callers
  // can pass row objects without casting.
  project: { title?: string | null; description?: string | null; translations?: unknown },
  field: "title" | "description" | "seo_body",
  locale: string = "en"
): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const translations = project.translations as Record<string, any> | null | undefined
  const localeValue = translations?.[locale]?.[field]
  if (localeValue && typeof localeValue === "string" && localeValue.trim()) {
    return localeValue
  }
  // Fallback to main column. seo_body has no column — it lives only in
  // translations (written by /api/admin/generate-seo-body), so absence
  // simply returns "".
  return ((project as Record<string, unknown>)[field] as string | null ?? "") as string
}

// ─── Scope vocabulary ──────────────────────────────────────────────────────
// Project scope is stored on projects.project_type as a plain display string
// ("New Build" / "Renovation" / "Interior Design"). This module canonicalises
// those to stable slugs so translation is deterministic, and ships a
// translation map for the two supported locales (nl, en).
//
// The canonical slugs are NOT written back to the DB by this PR — existing
// rows keep their display-string values. canonicalizeScope() accepts either
// form so reads work without a data migration. New writes from the edit
// dropdown continue to store the display string to stay compatible with
// code paths (import flow, edit-page equality checks) that haven't been
// migrated yet.

export const PROJECT_SCOPES = ["new_build", "renovation", "interior_design"] as const
export type ProjectScope = typeof PROJECT_SCOPES[number]

type ScopeLocale = "nl" | "en"

const SCOPE_LABELS: Record<ProjectScope, Record<ScopeLocale, string>> = {
  new_build: {
    en: "New Build",
    nl: "Nieuwbouw",
  },
  renovation: {
    en: "Renovation",
    nl: "Renovatie",
  },
  interior_design: {
    en: "Interior Design",
    nl: "Interieur design",
  },
}

/**
 * Display label for a scope slug in a given locale. Falls back to English
 * if the locale isn't Dutch or English. Returns null when the slug is
 * unknown so callers can decide how to handle stale data.
 */
export function translateScope(
  slug: ProjectScope | null | undefined,
  locale: string,
): string | null {
  if (!slug) return null
  const entry = SCOPE_LABELS[slug]
  if (!entry) return null
  if (locale === "nl") return entry.nl
  return entry.en
}

/**
 * Map any historical input to the canonical scope slug. Accepts:
 *   - the canonical slugs themselves ('new_build', 'renovation', …)
 *   - the English display strings currently stored in the DB
 *     ('New Build', 'Renovation', 'Interior Design')
 *   - the kebab-case variants used by the import flow
 *     ('new-build', 'renovated', 'interior-designed')
 *   - case/whitespace variants of any of the above
 *
 * Returns null when the input isn't a known scope. Callers that read
 * `projects.project_type` should treat null as "this isn't a scope — it
 * might be a UUID or a type category string".
 */
export function canonicalizeScope(input: string | null | undefined): ProjectScope | null {
  if (!input) return null
  const normalised = input.trim().toLowerCase().replace(/[\s-]+/g, "_")
  switch (normalised) {
    case "new_build":
      return "new_build"
    case "renovation":
    case "renovated":
      return "renovation"
    case "interior_design":
    case "interior_designed":
      return "interior_design"
    default:
      return null
  }
}

/**
 * Convenience: translate a raw input (display string or slug) directly,
 * without having to canonicalise first.
 */
export function translateScopeInput(
  input: string | null | undefined,
  locale: string,
): string | null {
  const slug = canonicalizeScope(input)
  return translateScope(slug, locale)
}

// ─── Building type vocabulary ──────────────────────────────────────────────
// Stored on projects.building_type as kebab-case slugs ("villa", "house",
// "chalet"). Een tuinhuis is sinds migratie 299 een ruimte, geen gebouwtype:
// het is een secundair object in de tuin van een villa. Unlike scope, the DB already holds canonical slugs so
// canonicalize() just normalises casing and accepts a few common variants.
//
// PROJECT_BUILDING_TYPES is the source of truth for filter UI (replaces
// the DB taxonomy, die scope-waarden droeg onder de naam building_type
// en sinds migratie 282 project_scope heet). One place to add a value
// when the enum grows.

export const PROJECT_BUILDING_TYPES = [
  "villa",
  "house",
  "apartment",
  "townhouse",
  "bungalow",
  "chalet",
  "farm",
  "other",
] as const
export type ProjectBuildingType = typeof PROJECT_BUILDING_TYPES[number]

const BUILDING_TYPE_LABELS: Record<ProjectBuildingType, Record<ScopeLocale, string>> = {
  villa: { en: "Villa", nl: "Villa" },
  house: { en: "House", nl: "Huis" },
  apartment: { en: "Apartment", nl: "Appartement" },
  townhouse: { en: "Townhouse", nl: "Stadswoning" },
  bungalow: { en: "Bungalow", nl: "Bungalow" },
  chalet: { en: "Chalet", nl: "Chalet" },
  farm: { en: "Farm", nl: "Boerderij" },
  other: { en: "Other", nl: "Anders" },
}

export function translateBuildingType(
  slug: ProjectBuildingType | null | undefined,
  locale: string,
): string | null {
  if (!slug) return null
  const entry = BUILDING_TYPE_LABELS[slug]
  if (!entry) return null
  if (locale === "nl") return entry.nl
  return entry.en
}

/**
 * Map any input to a canonical building-type slug. Accepts:
 *   - the slug itself ("villa", "chalet")
 *   - underscored variants ("garden_house")
 *   - title-case display strings ("Villa", "Garden House")
 *   - case/whitespace variants
 *
 * Returns null when the input doesn't match a known building type.
 */
export function canonicalizeBuildingType(
  input: string | null | undefined,
): ProjectBuildingType | null {
  if (!input) return null
  const normalised = input.trim().toLowerCase().replace(/[\s_]+/g, "-")
  return (PROJECT_BUILDING_TYPES as readonly string[]).includes(normalised)
    ? (normalised as ProjectBuildingType)
    : null
}

/**
 * Convenience: translate a raw input (slug, display string, or near-miss)
 * directly without canonicalising first.
 */
export function translateBuildingTypeInput(
  input: string | null | undefined,
  locale: string,
): string | null {
  const slug = canonicalizeBuildingType(input)
  return translateBuildingType(slug, locale)
}

// ─── Project type category vocabulary ──────────────────────────────────────
// Rendered on the project detail "TYPE" spec and in related/similar project
// cards. Values come from the `categories` table via
// `projects.project_type_category_id`. The slug column on `categories` is the
// stable identifier — display names are English and not localised in the DB.
//
// Most category slugs used as project types overlap with
// PROJECT_BUILDING_TYPES (villa / house / apartment / …). The only extras
// are project-kind categories like "extension". Keep the map exhaustive for
// the known parent-level categories so we never fall back to English.

const CATEGORY_NAME_LABELS: Record<string, Record<ScopeLocale, string>> = {
  villa: { en: "Villa", nl: "Villa" },
  house: { en: "House", nl: "Huis" },
  apartment: { en: "Apartment", nl: "Appartement" },
  townhouse: { en: "Townhouse", nl: "Stadswoning" },
  bungalow: { en: "Bungalow", nl: "Bungalow" },
  chalet: { en: "Chalet", nl: "Chalet" },
  farm: { en: "Farm", nl: "Boerderij" },
  extension: { en: "Extension", nl: "Uitbouw" },
  other: { en: "Other", nl: "Anders" },
  // Arco Public (migratie 383): de zes projecttypes.
  hotel: { en: "Hotel", nl: "Hotel" },
  "restaurant-bar": { en: "Restaurant & bar", nl: "Restaurant & bar" },
  shop: { en: "Shop", nl: "Winkel" },
  office: { en: "Office", nl: "Kantoor" },
  "wellness-sport": { en: "Wellness & sport", nl: "Wellness & sport" },
  "culture-public": { en: "Culture & public", nl: "Cultuur & publiek" },
}

/**
 * Translate a category used as a project type. Accepts either the slug
 * ("villa", "chalet") or the English display name ("Villa",
 * "Garden house") so callers can pass whatever they have in hand without
 * normalising first. Returns null when the input isn't a known category —
 * the caller can then fall back to the raw value.
 */
export function translateCategoryName(
  input: string | null | undefined,
  locale: string,
): string | null {
  if (!input) return null
  const slug = input.trim().toLowerCase().replace(/[\s_]+/g, "-")
  const entry = CATEGORY_NAME_LABELS[slug]
  if (!entry) return null
  if (locale === "nl") return entry.nl
  return entry.en
}

// ─── Project style vocabulary ──────────────────────────────────────────────
// Stored in `project_taxonomy_options` with taxonomy_type = 'project_style'.
// Projects reference style options by UUID via the `style_preferences`
// column (array of ids). Callers resolve the UUID to the option row and
// pass either the slug or the English name here to get a locale label.
//
// The style list is stable enough to maintain by hand — changes require a
// DB migration anyway.

const PROJECT_STYLE_LABELS: Record<string, Record<ScopeLocale, string>> = {
  modern: { en: "Modern", nl: "Modern" },
  contemporary: { en: "Contemporary", nl: "Hedendaags" },
  traditional: { en: "Traditional", nl: "Traditioneel" },
  minimalist: { en: "Minimalist", nl: "Minimalistisch" },
  industrial: { en: "Industrial", nl: "Industrieel" },
  scandinavian: { en: "Scandinavian", nl: "Scandinavisch" },
  mediterranean: { en: "Mediterranean", nl: "Mediterraan" },
  rustic: { en: "Rustic", nl: "Rustiek" },
  "mid-century-modern": { en: "Mid-Century Modern", nl: "Mid-Century Modern" },
  bohemian: { en: "Bohemian", nl: "Bohemian" },
  coastal: { en: "Coastal", nl: "Kust" },
  farmhouse: { en: "Farmhouse", nl: "Landelijk" },
  transitional: { en: "Transitional", nl: "Transitioneel" },
  "urban-modern": { en: "Urban Modern", nl: "Urban Modern" },
  eclectic: { en: "Eclectic", nl: "Eclectisch" },
}

/**
 * Translate a project style. Accepts either the slug ("modern",
 * "mid-century-modern") or the English display name ("Modern",
 * "Mid-Century Modern"). Returns null for unknown inputs so callers can
 * fall back to the raw value.
 */
export function translateProjectStyle(
  input: string | null | undefined,
  locale: string,
): string | null {
  if (!input) return null
  const slug = input.trim().toLowerCase().replace(/[\s_]+/g, "-")
  const entry = PROJECT_STYLE_LABELS[slug]
  if (!entry) return null
  if (locale === "nl") return entry.nl
  return entry.en
}

// ─── Professional service vocabulary ───────────────────────────────────────
// Categories with category_type = 'Professional'. Populated on the
// `categories` table and referenced by companies.primary_service_id +
// company_services.category_id. The DB has a `name_nl` column for these,
// but RPC returns (mv_professional_summary.primary_service_name,
// search_professionals.services_offered) only expose the English `name`,
// so we maintain a parallel map here keyed by slug / English display name.
//
// Covers parent services (Design & Planning, Construction, Finishing,
// Systems, Outdoor & Garden) and all child services (Architect, Builder,
// Interior Designer, …) — the full set from the categories table.

const PROFESSIONAL_SERVICE_LABELS: Record<string, Record<ScopeLocale, string>> = {
  // Parents
  "design-planning": { en: "Design & Planning", nl: "Ontwerp & Planning" },
  construction: { en: "Construction", nl: "Bouw" },
  finishing: { en: "Finishing", nl: "Afwerking" },
  systems: { en: "Systems", nl: "Installaties" },
  "outdoor-garden": { en: "Outdoor & Garden", nl: "Buiten & Tuin" },
  // Eén naam per dienst: het beroep (Keukenstudio, Zwembadbouwer), gelijk aan
  // categories.name / name_nl (migratie 306). Houd ze gelijk.
  // Design & Planning
  architect: { en: "Architect", nl: "Architect" },
  "interior-designer": { en: "Interior designer", nl: "Interieurarchitect" },
  "garden-designer": { en: "Garden designer", nl: "Tuinontwerper" },
  "structural-engineer": { en: "Structural engineer", nl: "Constructeur" },
  "lighting-designer": { en: "Lighting designer", nl: "Lichtontwerper" },
  // Construction
  builder: { en: "Builder", nl: "Aannemer" },
  "tiles-stones": { en: "Tile store", nl: "Tegelwinkel" },
  roofing: { en: "Roofer", nl: "Dakdekker" },
  "windows-doors": { en: "Window & door supplier", nl: "Kozijnenleverancier" },
  kitchens: { en: "Kitchen studio", nl: "Keukenstudio" },
  bathrooms: { en: "Bathroom studio", nl: "Badkamerstudio" },
  "stairs-elevator": { en: "Stair maker", nl: "Trappenmaker" },
  "swimming-pools": { en: "Pool builder", nl: "Zwembadbouwer" },
  // Renamed from "Saunas & Spas" — the broader umbrella (sauna, hammam,
  // home spa); the old slug kept here as alias for any stale references.
  wellness: { en: "Wellness builder", nl: "Wellnessbouwer" },
  "saunas-spas": { en: "Wellness builder", nl: "Wellnessbouwer" },
  // Finishing
  painter: { en: "Painter", nl: "Schilder" },
  flooring: { en: "Flooring store", nl: "Vloerenwinkel" },
  "cabinet-maker": { en: "Cabinet maker", nl: "Meubelmaker" },
  "interior-stylist": { en: "Interior stylist", nl: "Interieurstylist" },
  upholstery: { en: "Upholsterer", nl: "Stoffeerder" },
  fireplace: { en: "Fireplace store", nl: "Haardenwinkel" },
  // `photographer` is the real categories.slug; `photgraphy` is a
  // misspelled legacy key kept so stored values still resolve.
  photographer: { en: "Photographer", nl: "Fotograaf" },
  photgraphy: { en: "Photographer", nl: "Fotograaf" },
  furniture: { en: "Furniture store", nl: "Meubelwinkel" },
  art: { en: "Gallery", nl: "Galerie" },
  lighting: { en: "Lighting store", nl: "Verlichtingswinkel" },
  // Systems
  "electrical-systems": { en: "Electrician", nl: "Elektricien" },
  "heating-ventilation": { en: "Heating installer", nl: "Verwarmingsinstallateur" },
  "solar-installer": { en: "Solar installer", nl: "Zonnepaneelinstallateur" },
  "smart-homes": { en: "Smart home installer", nl: "Domotica-installateur" },
  "security-systems": { en: "Security company", nl: "Beveiligingsbedrijf" },
  // Outdoor & Garden
  gardener: { en: "Gardener", nl: "Hovenier" },
  "outdoor-furniture": { en: "Outdoor furniture store", nl: "Tuinmeubelwinkel" },
  "shed-builder": { en: "Garden house builder", nl: "Tuinhuisbouwer" },
  "fencing-gates": { en: "Fence & gate installer", nl: "Hekwerkinstallateur" },
  "outdoor-lighting": { en: "Outdoor lighting store", nl: "Buitenverlichtingswinkel" },
}

/**
 * Translate a professional service category. Accepts either the slug
 * ("architect", "interior-designer") or the English display name
 * ("Architect", "Interior Designer"). Returns null for unknown inputs.
 */
export function translateProfessionalService(
  input: string | null | undefined,
  locale: string,
): string | null {
  if (!input) return null
  const slug = input.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/&/g, "").replace(/\s*-\s*/g, "-")
  const direct = PROFESSIONAL_SERVICE_LABELS[slug]
  if (direct) {
    if (locale === "nl") return direct.nl
    return direct.en
  }
  // Try lookup by exact English display-name match as a fallback (handles
  // values that aren't clean slugs, e.g. "Photgrapher" from the DB).
  const byName = Object.values(PROFESSIONAL_SERVICE_LABELS).find((entry) => entry.en === input)
  if (byName) {
    if (locale === "nl") return byName.nl
    return byName.en
  }
  return null
}
