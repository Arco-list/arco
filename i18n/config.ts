export const locales = ['en', 'nl'] as const
export type Locale = (typeof locales)[number]
export const defaultLocale: Locale = 'nl'

/**
 * Het adres draagt taal én land: /nl-nl/…, /en-nl/… (taal eerst, dan land,
 * zoals hreflang: nl-NL, en-NL). Intern blijft de locale de TAAL ("nl",
 * "en"): daar hangen de vertalingen en alle taalchecks aan. Een nieuw land
 * komt hier als eigen locale bij (bijv. "nl-be" → /nl-be).
 *
 * Bouw een adres met de taal NOOIT als `/${locale}/…`, maar met
 * localeSegment(locale); de oude adressen /nl/… en /en/… verwijzen permanent
 * door (middleware.ts).
 */
export const LOCALE_SEGMENT: Record<Locale, string> = { nl: 'nl-nl', en: 'en-nl' }
export const HREFLANG: Record<Locale, string> = { nl: 'nl-NL', en: 'en-NL' }
export const localeSegment = (locale: string): string => LOCALE_SEGMENT[locale as Locale] ?? LOCALE_SEGMENT[defaultLocale]
export const hreflangOf = (locale: string): string => HREFLANG[locale as Locale] ?? HREFLANG[defaultLocale]

/** Het land (ISO-code) van elke locale. Nu allebei Nederland. */
export const LOCALE_COUNTRY: Record<Locale, string> = { nl: 'NL', en: 'NL' }
/** De taal van elke locale (bij "nl-be" straks "nl"). */
export const LOCALE_LANGUAGE: Record<Locale, string> = { nl: 'nl', en: 'en' }

/**
 * De locale voor een eerste bezoek zonder taalsegment: het land van de
 * bezoeker (uit het IP, alleen als dat land een locale heeft) en de taal van
 * de browser. Zonder passend land: Nederland. Binnen het land: de gevraagde
 * taal, anders Engels, anders de eerste locale van dat land.
 */
export function resolveLocale(country: string | null | undefined, language: string | null | undefined): Locale {
  const wanted = (country ?? '').toUpperCase()
  const inCountry = (c: string) => locales.filter((l) => LOCALE_COUNTRY[l] === c)
  const pool = inCountry(wanted).length > 0 ? inCountry(wanted) : inCountry(LOCALE_COUNTRY[defaultLocale])
  const lang = (language ?? '').toLowerCase()
  return pool.find((l) => LOCALE_LANGUAGE[l] === lang) ?? pool.find((l) => LOCALE_LANGUAGE[l] === 'en') ?? pool[0] ?? defaultLocale
}

/** Het eerste padsegment → locale, voor zowel de nieuwe (/nl-nl) als de oude (/nl) vorm; null als het geen taalsegment is. */
export function localeOfSegment(segment: string | null | undefined): Locale | null {
  const s = (segment ?? '').toLowerCase()
  for (const l of locales) if (s === LOCALE_SEGMENT[l] || s === l) return l
  return null
}

/** Het pad zonder taalsegment: "/nl-nl/projects" → "/projects", "/en-nl" → "/". Ook voor de oude vorm (/nl/…). */
export function stripLocaleSegment(pathname: string | null | undefined): string {
  const path = pathname ?? ''
  const m = path.match(/^\/([^/]+)(\/.*)?$/)
  if (m && localeOfSegment(m[1])) return m[2] || '/'
  return path || '/'
}
