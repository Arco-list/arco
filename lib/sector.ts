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
