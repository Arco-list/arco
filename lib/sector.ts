/**
 * De sector van een projecttype of ruimte (migratie 383): wonen (arco),
 * public (arco public: hotels, restaurants, winkels, kantoren, wellness,
 * cultuur) of beide (Exterieur, Tuin, Wellness, Terras, Overig).
 *
 * De woonkant leest alleen RESIDENTIAL_SECTORS, zodat Lobby of Hotel daar
 * nooit in een filter, hub of fototag opduikt.
 */
export const SECTORS = ["residential", "public", "both"] as const
export type Sector = (typeof SECTORS)[number]

export const RESIDENTIAL_SECTORS: Sector[] = ["residential", "both"]
export const PUBLIC_SECTORS: Sector[] = ["public", "both"]

export const SECTOR_LABEL: Record<Sector, { nl: string; en: string }> = {
  residential: { nl: "Wonen", en: "Residential" },
  public: { nl: "Public", en: "Public" },
  both: { nl: "Beide", en: "Both" },
}
export const SECTOR_DOT: Record<Sector, string> = {
  residential: "bg-[#1c1c1a]",
  public: "bg-[#016D75]",
  both: "bg-[#a1a1a0]",
}
export const isSector = (v: unknown): v is Sector => typeof v === "string" && (SECTORS as readonly string[]).includes(v)

/** De sector van een project zelf (migratie 384): een project is het een of het ander. */
export type ProjectSector = "residential" | "public"

/** De zes public projecttypes (categories.slug), met wat eronder valt: de instructie voor Claude. */
export const PUBLIC_TYPES = [
  { slug: "hotel", covers: "hotels, boutique hotels, resorts, B&Bs and guesthouses" },
  { slug: "restaurant-bar", covers: "restaurants, cafés, bars and clubs" },
  { slug: "shop", covers: "shops, showrooms, department stores and salons" },
  { slug: "office", covers: "offices, workplaces, studios and coworking spaces" },
  { slug: "wellness-sport", covers: "spas, gyms, sports clubs and private clinics" },
  { slug: "culture-public", covers: "museums, galleries, schools, courthouses and government buildings" },
] as const
export const PUBLIC_TYPE_SLUGS: string[] = PUBLIC_TYPES.map((t) => t.slug)
export const RESIDENTIAL_TYPE_SLUGS = ["villa", "apartment", "townhouse", "bungalow", "chalet", "farm", "extension"]

/**
 * De ruimtes van Arco Public in leesvolgorde: eerst het gebouw, dan de
 * ruimtes van de zes types, dan buiten. "other" staat er niet in: geen
 * ingang die iemand zoekt.
 */
export const PUBLIC_SPACE_ORDER = [
  "exterior", "lobby", "restaurant", "bar", "room", "shop-floor", "workspace", "meeting-room", "wellness", "garden", "terrace",
]

/**
 * Het label van de plek op een public project (projects.venue_name,
 * migratie 390), volgens het type: een hotel heet "Hotel", een restaurant
 * "Restaurant". Zonder passend type: "Opdrachtgever". Accepteert de slug
 * (hotel), de Engelse naam uit de database (Hotel, Restaurant & bar) of de
 * Nederlandse (Winkel, Kantoor).
 */
export function venueLabel(type: string | null | undefined, locale: string): string {
  const nl = locale === "nl"
  const key = (type ?? "").trim().toLowerCase().replace(/\s*&\s*/g, "-").replace(/\s+/g, "-")
  switch (key) {
    case "hotel": return "Hotel"
    case "restaurant-bar": return "Restaurant"
    case "shop": case "winkel": return nl ? "Winkel" : "Shop"
    case "office": case "kantoor": return nl ? "Kantoor" : "Office"
    default: return nl ? "Opdrachtgever" : "Client"
  }
}
