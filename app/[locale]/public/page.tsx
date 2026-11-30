import type { Metadata } from "next"

import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { HeroSection, type HeroProject } from "@/components/hero-section"
import { BrowseSection, type BrowseCard } from "@/components/browse-section"
import { PositioningSection } from "@/components/positioning-section"
import { RecentProjects, type RecentProject } from "@/components/recent-projects"
import { HowArcoWorks } from "@/components/how-arco-works"
import { FeaturedCompanies, type FeaturedCompany } from "@/components/featured-companies"
import { MembershipCTA } from "@/components/membership-cta"
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { loadPublicData, loadPublicSpaces, requirePublicAdmin } from "@/lib/public/queries"
import { proNamePluralOf } from "@/lib/professional-hubs"
import { spaceNoun } from "@/lib/type-labels"
import { PUBLIC_PROJECTS } from "@/lib/edition"

/**
 * De homepage van Arco Public: dezelfde opbouw als de Arco-homepage
 * (app/[locale]/page.tsx) — hero, de rails, pay-off, uitgelichte projecten,
 * hoe het werkt, bedrijven, lidmaatschap — met de projecten, types en
 * ruimtes van public. De secties lezen de editie zelf (lib/edition) voor
 * hun teksten en links.
 *
 * Voorlopig alleen voor admins. Staat er nog niets live, dan toont de
 * pagina de projecten in bewerking, zodat je hem gevuld ziet terwijl je
 * hem vult; de balk linksonder zegt dat.
 */

export const dynamic = "force-dynamic"
export const metadata: Metadata = {
  title: "Arco Public",
  robots: { index: false, follow: false },
}

const PLACEHOLDER_IMAGE = "/placeholder.svg?height=1080&width=1920"

export default async function PublicHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  const nl = locale === "nl"
  await requirePublicAdmin()

  const data = await loadPublicData(locale, { includeDrafts: true })
  const live = data.projects.filter((p) => p.status === "published")
  const preview = live.length === 0
  // Zolang er niets live staat: de projecten in bewerking als voorbeeld.
  const pool = preview ? data.projects : live
  const withPhoto = pool.filter((p) => p.image && p.slug)
  const svc = createServiceRoleSupabaseClient() as any

  // ── Hero: de uitgelichte projecten eerst, dan de nieuwste ────────────
  const heroProjects: HeroProject[] = withPhoto.slice(0, 5).map((p) => ({
    id: p.id,
    title: p.title,
    href: `/projects/${p.slug}`,
    imageUrl: p.image,
    caption: [p.projectType, p.location ? `in ${p.location}` : null].filter(Boolean).join(" ") || undefined,
  }))
  const hero = heroProjects.length > 0
    ? heroProjects
    : [{ id: "placeholder", title: "Arco Public", href: PUBLIC_PROJECTS, imageUrl: PLACEHOLDER_IMAGE }]

  // ── Rails: projecttypes, ruimtes, professionals ──────────────────────
  const browseProjects: BrowseCard[] = data.types.map((tp) => ({
    id: tp.slug,
    title: tp.label,
    href: `${PUBLIC_PROJECTS}?type=${encodeURIComponent(tp.slug)}`,
    imageUrl: tp.image,
  }))
  const spaces = await loadPublicSpaces(locale, pool.map((p) => p.id))
  // Alleen ruimtes met een beeld: een rail van grijze vlakken zegt niets.
  const browseSpaces: BrowseCard[] = spaces
    .filter((s) => s.image)
    .map((s) => ({
      id: s.slug,
      title: spaceNoun(s.slug, locale),
      href: `${PUBLIC_PROJECTS}?space=${encodeURIComponent(s.slug)}`,
      imageUrl: s.image,
    }))
  const { data: serviceRows } = await svc
    .from("categories")
    .select("id,name,name_nl,slug,image_url,pro_name_plural,pro_name_plural_nl")
    .eq("is_active", true).eq("in_home_carrousel", true).eq("category_type", "Professional").eq("category_hierarchy", 2)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .limit(5)
  const browseProfessionals: BrowseCard[] = ((serviceRows ?? []) as any[]).map((c) => ({
    id: c.id,
    title: proNamePluralOf(c, locale),
    href: `/professionals?services=${encodeURIComponent(c.id)}`,
    imageUrl: c.image_url ?? null,
  }))

  // ── Uitgelichte projecten ────────────────────────────────────────────
  const recentProjects: RecentProject[] = withPhoto.slice(0, 6).map((p) => ({
    id: p.id,
    title: p.title,
    href: `/projects/${p.slug}`,
    imageUrl: p.image,
    subtitle: [p.projectType, p.location].filter(Boolean).join(" · ") || undefined,
  }))

  // ── Bedrijven: de eigenaren van de public projecten ──────────────────
  let featuredCompanies: FeaturedCompany[] = []
  if (pool.length > 0) {
    const { data: owners } = await svc
      .from("project_professionals")
      .select("project_id, company:companies!inner(id, name, slug, city, country, logo_url, hero_photo_url, status, primary_service:categories!companies_primary_service_id_fkey(name, name_nl))")
      .in("project_id", pool.map((p) => p.id))
      .eq("is_project_owner", true)
      .not("company_id", "is", null)
    const photoByProject = new Map(pool.map((p) => [p.id, p.image]))
    const seen = new Set<string>()
    for (const row of (owners ?? []) as any[]) {
      const c = row.company
      if (!c || seen.has(c.id)) continue
      seen.add(c.id)
      const service = c.primary_service as { name: string; name_nl: string | null } | null
      featuredCompanies.push({
        id: c.id,
        name: c.name,
        title: (nl ? service?.name_nl : null) ?? service?.name ?? "Professional",
        location: [c.city, c.country].filter(Boolean).join(", "),
        image: c.hero_photo_url ?? photoByProject.get(row.project_id) ?? "/placeholder.svg?height=300&width=300",
        logoUrl: c.logo_url ?? null,
        href: `/professionals/${c.slug ?? c.id}`,
      })
    }
    featuredCompanies = featuredCompanies.sort(() => Math.random() - 0.5).slice(0, 3)
  }

  return (
    <div className="min-h-screen bg-background">
      <Header transparent />
      <main className="pt-0">
        <HeroSection projects={hero} />
        <BrowseSection projects={browseProjects} spaces={browseSpaces} professionals={browseProfessionals} />
        <PositioningSection />
        <RecentProjects projects={recentProjects} />
        <HowArcoWorks />
        <FeaturedCompanies companies={featuredCompanies} />
        <MembershipCTA />
      </main>
      <Footer />

      {/* Alleen voor admins zolang Arco Public niet open is. */}
      <div
        className="text-[12px]"
        style={{ position: "fixed", left: 16, bottom: 16, zIndex: 40, padding: "8px 12px", background: "rgba(28,28,26,0.88)", color: "#fafaf9", borderRadius: 4, maxWidth: "calc(100vw - 32px)" }}
      >
        {nl
          ? `Admin-voorbeeld · ${data.liveCount} live · ${data.draftCount} in bewerking${preview && data.projects.length > 0 ? " (getoond, nog niets live)" : ""}`
          : `Admin preview · ${data.liveCount} live · ${data.draftCount} in progress${preview && data.projects.length > 0 ? " (shown, nothing live yet)" : ""}`}
      </div>
    </div>
  )
}
