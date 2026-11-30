import Link from "next/link"
import { getLocale, getTranslations } from "next-intl/server"
import { translateScope, type ProjectScope } from "@/lib/project-translations"

export interface PhotographerCredit {
  name: string
  /** Company slug — required when isLive=true to render the link. */
  slug: string | null
  /** True when the photographer's company page is publicly viewable. */
  isLive: boolean
}

interface SpecificationsBarProps {
  location: string | null
  year: number | null
  type: string | null
  /** Canonical scope slug — translated to the current locale on render. */
  scope: ProjectScope | null
  /** Deelproject: de ruimte (Tuin, Keuken) staat in het scopevak; wint
   *  van `scope`. */
  scopeLabel?: string | null
  style: string | null
  photographer?: PhotographerCredit | null
  /** Arco Public: de plek (hotel, restaurant, …) met het label van het type
   *  en zo mogelijk een link naar hun website (migratie 390). */
  venue?: { label: string; name: string; website: string | null } | null
}

export async function SpecificationsBar({ location, year, type, scope, scopeLabel, style, photographer, venue }: SpecificationsBarProps) {
  const t = await getTranslations("project_detail")
  const locale = await getLocale()

  const photographerNode = photographer
    ? (photographer.isLive && photographer.slug
      ? (
        <Link href={`/photographers/${photographer.slug}`} className="text-link-plain">
          {photographer.name} →
        </Link>
      )
      : photographer.name)
    : null

  const venueNode = venue
    ? (venue.website
      ? (
        // Zoals website en adres in de detailsbalk van een bedrijf
        // (components/professional/spec-website): grijs, pijl, geen onderstreping.
        <a href={venue.website} target="_blank" rel="noopener noreferrer" className="text-link-plain">
          {venue.name} →
        </a>
      )
      : venue.name)
    : null

  const specs = [
    // De plek eerst: bij een hotel is de naam van het hotel het eerste wat je zoekt.
    ...(venue ? [{ label: venue.label, value: venueNode }] : []),
    { label: t("location"), value: location },
    { label: t("year"), value: year },
    { label: t("type"), value: type },
    { label: t("scope"), value: scopeLabel ?? translateScope(scope, locale) },
    { label: t("style"), value: style },
    { label: t("photographer"), value: photographerNode },
  ].filter(spec => spec.value)

  if (specs.length === 0) return null

  return (
    <section className="specifications-bar">
      {specs.map((spec) => (
        <div key={spec.label} className="spec-item">
          <span className="arco-eyebrow">{spec.label}</span>
          <div className="arco-card-title">{spec.value}</div>
        </div>
      ))}
    </section>
  )
}
