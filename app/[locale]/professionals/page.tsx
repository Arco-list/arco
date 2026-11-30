import type { Metadata } from "next"
import { proDiscoverTitle, proDiscoverDescription } from "@/lib/seo/copy"
import { fetchProDiscoverFacts } from "@/lib/seo/facts"
import { Header } from "@/components/header"
import { ProfessionalsFilterBar } from "@/components/professionals-filter-bar"
import { ProfessionalsGrid } from "@/components/professionals-grid"
import { ProfessionalFilterProvider } from "@/contexts/professional-filter-context"
import { FilterErrorBoundary } from "@/components/filter-error-boundary"
import { fetchDiscoverProfessionals } from "@/lib/professionals/queries"
import { logger } from "@/lib/logger"
import { TrackPageView } from "@/components/track-view"
import { getSiteUrl } from "@/lib/utils"
import { locales, defaultLocale, localeSegment, hreflangOf } from "@/i18n/config"
import { getProfessionalHubs, proNamePluralOf } from "@/lib/professional-hubs"
import { proHubToDef } from "@/components/professional/professional-hub-page"
import { ProfessionalsDiscoverOutro } from "@/components/professionals-discover-outro"
import { ProfessionalPopularSearches } from "@/components/professional-popular-searches"
import { DiscoverBottomSwitcher } from "@/components/professional/discover-bottom-switcher"
import { ServiceHubProse } from "@/components/professional/service-hub-prose"
import { SERVICE_HUB_PROSE } from "@/lib/professional-hubs"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { noIndexWhenFiltered } from "@/lib/seo-utils"
import { isDiscoverService } from "@/lib/professionals/discover-services"

// De teksten staan in lib/seo/copy.ts — zie de toelichting bij
// app/[locale]/projects/page.tsx.
//
// "Erkende" is eruit: dat is een keurmerk dat Arco niet uitgeeft. Wat
// deze pagina wél kan bewijzen staat er nu, met cijfers: hoeveel
// bedrijven, en in welke plaatsen hun werk staat.

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}): Promise<Metadata> {
  const { locale } = await params
  const filters = await searchParams
  const facts = await fetchProDiscoverFacts()
  const meta = {
    title: proDiscoverTitle(locale),
    description: proDiscoverDescription(locale, facts),
  }
  const baseUrl = getSiteUrl()
  const canonical = `${baseUrl}/${localeSegment(locale)}/professionals`
  const languages = Object.fromEntries(
    locales.map((l) => [hreflangOf(l), `${baseUrl}/${localeSegment(l)}/professionals`])
  )

  return {
    title: meta.title,
    description: meta.description,
    ...noIndexWhenFiltered(filters),
    alternates: {
      canonical,
      languages: { ...languages, "x-default": `${baseUrl}/${localeSegment(defaultLocale)}/professionals` },
    },
    openGraph: {
      title: `${meta.title} | Arco`,
      description: meta.description,
      url: canonical,
      type: "website",
    },
  }
}

export const revalidate = 300

export default async function ProfessionalsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  let professionals: Awaited<ReturnType<typeof fetchDiscoverProfessionals>>["professionals"] = []
  let total = 0

  // Hub definitions let the provider swap the URL to a hub path
  // (/professionals/amsterdam) when the filter exactly matches one. The
  // full hub list also feeds the "Populaire zoekopdrachten" directory in
  // the page outro.
  let hubs: Awaited<ReturnType<typeof getProfessionalHubs>> = []
  let hubDefs: ReturnType<typeof proHubToDef>[] = []
  try {
    hubs = await getProfessionalHubs()
    hubDefs = hubs.map(proHubToDef)
  } catch { /* provider works fine without hub mapping */ }
  let publishedProjectCount = 0
  try {
    const supabase = await createServerSupabaseClient()
    const { count } = await supabase
      .from("projects")
      .select("id", { count: "exact", head: true })
      .eq("status", "published")
    publishedProjectCount = count ?? 0
  } catch { /* outro copy degrades to a wordy fallback */ }
  try {
    const result = await fetchDiscoverProfessionals(locale)
    professionals = result.professionals
    total = result.total
  } catch (error) {
    logger.error("Failed to render professionals discover page", { component: "ProfessionalsPage" }, error as Error)
  }

  // Service cards — the brand-row pattern from product discover. Only
  // services with a real bench behind them (10+ professionals) earn a
  // card; the hub aggregation already carries per-service counts, the
  // categories lookup adds the uuid the filter context selects on.
  // Elke dienst die zijn eigen hub haalt (de voorraaddrempel van de
  // hubs) krijgt een kaart; de kaarten zijn de ingang, dus zo volledig
  // als het aanbod.
  const MIN_SERVICE_CARD_COUNT = 1
  let serviceCards: { id: string; slug: string; name: string; nameNl: string | null; label: string }[] = []
  try {
    const qualifying = hubs
      .filter((h) => h.kind === "service" && h.serviceSlug && h.count >= MIN_SERVICE_CARD_COUNT && isDiscoverService(h.serviceSlug))
      .sort((a, b) => b.count - a.count)
    if (qualifying.length > 0) {
      const supabase = await createServerSupabaseClient()
      const { data: cats } = await supabase
        .from("categories")
        .select("id, slug, name, name_nl, pro_name_plural, pro_name_plural_nl")
        .in("slug", qualifying.map((h) => h.serviceSlug as string))
      const order = new Map(qualifying.map((h, i) => [h.serviceSlug as string, i]))
      serviceCards = (cats ?? [])
        .map((c) => {
          const nameNl = (c as { name_nl?: string | null }).name_nl ?? null
          // Hetzelfde woord als in het headermenu en op home: Architecten,
          // Keukenmakers — niet de categorienaam in het enkelvoud.
          return { id: c.id, slug: c.slug ?? "", name: c.name, nameNl, label: proNamePluralOf(c, locale) }
        })
        .sort((a, b) => (order.get(a.slug) ?? 99) - (order.get(b.slug) ?? 99))
    }
  } catch { /* the row simply doesn't render */ }

  return (
    <div className="min-h-screen bg-white">
      <TrackPageView path="/professionals" />
      <Header />
      <FilterErrorBoundary>
        <ProfessionalFilterProvider hubs={hubDefs}>
          <ProfessionalsFilterBar />

          <main>
            <ProfessionalsGrid
              professionals={professionals}
              initialTotal={total}
              serviceCards={serviceCards}
              preFooter={
                <>
                  <ProfessionalPopularSearches hubs={hubs} locale={locale} />
                  {/* Client switcher keeps the FAQ/prose in step with the
                      live filter state (shallow routing never re-renders
                      this server tree). All variants ride along
                      server-rendered; SSR shows the root outro. */}
                  <DiscoverBottomSwitcher
                    initialMatch="root"
                    rootOutro={
                      <ProfessionalsDiscoverOutro
                        locale={locale}
                        companyCount={total}
                        projectCount={publishedProjectCount}
                      />
                    }
                    proseBySlug={Object.fromEntries(
                      Object.keys(SERVICE_HUB_PROSE).map((slug) => [
                        slug,
                        <ServiceHubProse
                          key={slug}
                          hubSlug={slug}
                          locale={locale}
                          companyCount={hubs.find((h) => h.kind === "service" && h.serviceSlug === slug)?.count ?? 0}
                        />,
                      ]),
                    )}
                  />
                </>
              }
            />
          </main>
        </ProfessionalFilterProvider>
      </FilterErrorBoundary>
    </div>
  )
}
