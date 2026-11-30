/**
 * Landen van bedrijven. companies.country is vrije tekst in het Engels
 * ("Netherlands", "Belgium"); de landkeuze op /professionals werkt met
 * ISO-codes (zoals projects.country_code) en vertaalt hier heen en weer.
 * search_professionals filtert op de Engelse naam (migratie 391).
 */
export const COUNTRY_NAME_BY_CODE: Record<string, string> = {
  NL: "Netherlands", BE: "Belgium", DE: "Germany", FR: "France", GB: "United Kingdom",
  ES: "Spain", IT: "Italy", PT: "Portugal", CH: "Switzerland", AT: "Austria",
  DK: "Denmark", SE: "Sweden", NO: "Norway", LU: "Luxembourg", IE: "Ireland",
  US: "United States", CA: "Canada", AE: "United Arab Emirates",
}

const CODE_BY_NAME = new Map(Object.entries(COUNTRY_NAME_BY_CODE).map(([code, name]) => [name.toLowerCase(), code]))

/** ISO-code bij de Engelse landnaam van een bedrijf; null als onbekend. */
export const countryCodeOfName = (name: string | null | undefined): string | null =>
  name ? CODE_BY_NAME.get(name.trim().toLowerCase()) ?? null : null

/** Vanaf dit aantal bedrijven is een land voor bezoekers zichtbaar op /professionals; admins zien elk land. */
export const LIVE_COUNTRY_MIN_COMPANIES = 50

/** Werelddeel per land (Engelse naam, kleine letters), voor de landenfilters in admin. */
const CONTINENT_COUNTRIES: Record<string, string[]> = {
  Europe: ["netherlands", "belgium", "germany", "france", "united kingdom", "ireland", "spain", "italy", "portugal", "switzerland", "austria", "denmark", "sweden", "norway", "finland", "iceland", "luxembourg", "poland", "czech republic", "czechia", "slovakia", "hungary", "romania", "bulgaria", "greece", "croatia", "slovenia", "serbia", "bosnia and herzegovina", "montenegro", "north macedonia", "albania", "estonia", "latvia", "lithuania", "ukraine", "belarus", "moldova", "malta", "cyprus", "monaco", "liechtenstein", "san marino", "andorra", "turkey", "türkiye", "russia"],
  "North America": ["united states", "canada", "mexico", "costa rica", "panama", "guatemala", "dominican republic", "puerto rico", "cuba", "jamaica", "bahamas", "curaçao", "curacao", "aruba"],
  "South America": ["brazil", "argentina", "chile", "colombia", "peru", "uruguay", "ecuador", "venezuela", "bolivia", "paraguay", "suriname"],
  Asia: ["china", "japan", "south korea", "india", "indonesia", "thailand", "vietnam", "malaysia", "singapore", "philippines", "taiwan", "hong kong", "pakistan", "bangladesh", "sri lanka", "nepal", "kazakhstan", "israel", "united arab emirates", "saudi arabia", "qatar", "kuwait", "bahrain", "oman", "jordan", "lebanon", "iran", "iraq", "georgia", "armenia", "azerbaijan"],
  Africa: ["south africa", "morocco", "egypt", "tunisia", "algeria", "nigeria", "kenya", "ghana", "ethiopia", "tanzania", "senegal", "mauritius"],
  Oceania: ["australia", "new zealand", "fiji"],
}
const CONTINENT_BY_COUNTRY = new Map<string, string>(
  Object.entries(CONTINENT_COUNTRIES).flatMap(([continent, names]) => names.map((n) => [n, continent] as [string, string])),
)

/** Het werelddeel van een land (Engelse naam); "Other" als het niet in de lijst staat. */
export const continentOf = (country: string | null | undefined): string =>
  (country ? CONTINENT_BY_COUNTRY.get(country.trim().toLowerCase()) : undefined) ?? "Other"

/**
 * De landen die LIVE zijn: daar hebben we de bureaus gemaild en mogen
 * professionals en projecten gevonden worden. Alles daarbuiten staat op
 * noindex, buiten de sitemap, buiten de zoekfunctie en buiten discover voor
 * wie geen admin is (lib/seo/live-countries.ts). Een land live zetten is
 * het hier toevoegen.
 */
export const LIVE_COUNTRY_CODES: string[] = ["NL"]
export const LIVE_COUNTRY_NAMES: string[] = LIVE_COUNTRY_CODES.map((c) => COUNTRY_NAME_BY_CODE[c]).filter(Boolean)
export const isLiveCountryCode = (code: string | null | undefined) => LIVE_COUNTRY_CODES.includes((code ?? "NL").toUpperCase())
/** Een bedrijf zonder land telt als Nederland (de standaard van de kolom). */
export const isLiveCountryName = (name: string | null | undefined) =>
  !name?.trim() || LIVE_COUNTRY_NAMES.some((n) => n.toLowerCase() === name.trim().toLowerCase())
