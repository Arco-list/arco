import { stripLocaleSegment } from "@/i18n/config"

/**
 * De twee edities van de site: Arco (wonen) en Arco Public (hotels, horeca,
 * winkels, kantoren, wellness, cultuur). Welke editie je ziet hangt aan het
 * pad: alles onder /public is Arco Public. Header, menu's, homepagesecties
 * en footer lezen dit en passen logo, teksten en links aan.
 *
 * Projectpagina's, bedrijven en producten zijn gedeeld: die staan één keer
 * op de site en houden de Arco-header.
 */
export type Edition = "arco" | "public"

export const PUBLIC_HOME = "/public"
export const PUBLIC_PROJECTS = "/public/projects"

/** `path` met of zonder taalsegment (/public/projects of /nl-nl/public/projects). */
export function editionOfPath(path: string | null | undefined): Edition {
  const p = stripLocaleSegment(path)
  return p === PUBLIC_HOME || p.startsWith(`${PUBLIC_HOME}/`) ? "public" : "arco"
}

/**
 * Een Arco-link omzetten naar zijn tegenhanger in de editie: de homepage en
 * het projectoverzicht hebben er een, de rest is gedeeld en blijft staan.
 */
export function editionHref(edition: Edition, href: string): string {
  if (edition !== "public") return href
  const [base, query] = href.split("?")
  const q = query ? `?${query}` : ""
  if (base === "/") return `${PUBLIC_HOME}${q}`
  if (base === "/projects") return `${PUBLIC_PROJECTS}${q}`
  return href
}
