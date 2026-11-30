import { defineRouting } from 'next-intl/routing'
import { locales, defaultLocale, LOCALE_SEGMENT } from './config'

export const routing = defineRouting({
  locales,
  defaultLocale,
  // Altijd een segment, met taal en land: /nl-nl/… en /en-nl/… (i18n/config.ts).
  localePrefix: {
    mode: 'always',
    prefixes: Object.fromEntries(locales.map((l) => [l, `/${LOCALE_SEGMENT[l]}`])) as Record<(typeof locales)[number], string>,
  },
  // Built-in detection respects the NEXT_LOCALE cookie + Accept-Language.
  // middleware.ts pre-resolves the locale on cookie-less first visits so
  // non-Dutch browsers land on /en instead of /nl. defaultLocale stays
  // 'nl' as the final fallback when no Accept-Language is sent at all
  // (curl, server-to-server, etc.).
  localeDetection: true,
})
