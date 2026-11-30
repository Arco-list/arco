import type { Metadata } from "next"
import { BedDouble, Briefcase, Dumbbell, Landmark, ShoppingBag, UtensilsCrossed } from "lucide-react"

import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { FilterProvider } from "@/contexts/filter-context"
import { FilterErrorBoundary } from "@/components/filter-error-boundary"
import { DiscoverClient, type SpaceCard } from "@/components/discover-client"
import { fetchDiscoverProjects } from "@/lib/projects/queries"
import { requirePublicAdmin } from "@/lib/public/queries"
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { PUBLIC_TYPES } from "@/lib/sector"
import { PUBLIC_PROJECTS } from "@/lib/edition"
import { logger } from "@/lib/logger"

/**
 * Het projectoverzicht van Arco Public: dezelfde discoverpagina als
 * /projects — filterbalk (Ruimte, Type, Locatie), breadcrumb, kaarten,
 * sortering — op de public projecten, types en ruimtes (FilterProvider
 * sector="public", migratie 389). Geen hubpagina's: de filters blijven
 * gewone query-parameters (?type=hotel, ?space=lobby).
 *
 * Voorlopig alleen voor admins en niet in Google.
 */

export const dynamic = "force-dynamic"
export const metadata: Metadata = {
  title: "Projecten · Arco Public",
  robots: { index: false, follow: false },
}

/** Een pictogram per projecttype, als de ruimtecirkels op /projects. */
const TYPE_ICONS: Record<string, typeof BedDouble> = {
  hotel: BedDouble,
  "restaurant-bar": UtensilsCrossed,
  shop: ShoppingBag,
  office: Briefcase,
  "wellness-sport": Dumbbell,
  "culture-public": Landmark,
}

export default async function PublicProjectsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  const nl = locale === "nl"
  await requirePublicAdmin()

  let projects: Awaited<ReturnType<typeof fetchDiscoverProjects>> = []
  try {
    projects = await fetchDiscoverProjects(locale, undefined, { sector: "public" })
  } catch (error) {
    logger.error("Failed to render public projects discover page", { component: "PublicProjectsPage" }, error as Error)
  }

  // De zes projecttypes als cirkels op de ingang: bij public is het type de
  // eerste keuze (een hotel, een kantoor), zoals de ruimte dat bij wonen is.
  let typeCards: SpaceCard[] = []
  try {
    const svc = createServiceRoleSupabaseClient() as any
    const { data: rows } = await svc.from("categories").select("slug, name, name_nl").eq("sector", "public").eq("is_active", true)
    const bySlug = new Map(((rows ?? []) as Array<{ slug: string; name: string; name_nl: string | null }>).map((r) => [r.slug, r]))
    typeCards = PUBLIC_TYPES.map((pt) => {
      const row = bySlug.get(pt.slug)
      const Icon = TYPE_ICONS[pt.slug] ?? Landmark
      return {
        slug: pt.slug,
        label: (nl ? row?.name_nl : null) ?? row?.name ?? pt.slug,
        href: `${PUBLIC_PROJECTS}?type=${encodeURIComponent(pt.slug)}`,
        cutoutUrl: null,
        iconKey: null,
        icon: <Icon className="credit-icon-service" strokeWidth={1} />,
      }
    })
  } catch { /* zonder cirkels is de pagina nog steeds de pagina */ }

  return (
    <div className="min-h-screen bg-white">
      <Header />
      <FilterErrorBoundary>
        <FilterProvider sector="public">
          <DiscoverClient
            initialProjects={projects}
            spaceCards={typeCards}
            browseTitle={nl ? "Uitzonderlijke hotels, horeca, winkels en kantoren" : "Exceptional hotels, restaurants, shops and offices"}
          />
        </FilterProvider>
      </FilterErrorBoundary>
      <Footer />
    </div>
  )
}
