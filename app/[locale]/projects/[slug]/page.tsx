import { notFound, redirect } from "next/navigation"
import { canonicalizeScope, getProjectTranslation, translateCategoryName, translateProfessionalService, translateProjectStyle, translateScope } from "@/lib/project-translations"
import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { SubNav } from "@/components/project/sub-nav"
import { ProjectHero } from "@/components/project/project-hero"
import { focusFromRow } from "@/lib/images/focus"
import { ProjectHeader } from "@/components/project/project-header"
import { SpecificationsBar } from "@/components/project/specifications-bar"
import { fetchHiddenProjectIds, isHiddenProject } from "@/lib/seo/live-countries"
import { venueLabel } from "@/lib/sector"
import { PhotoTour } from "@/components/project/photo-tour"
import { getPhotoBrandTags } from "@/lib/projects/photo-brand-tags"
import { pickHeroPhoto } from "@/lib/projects/hero-photo"
import { CreditedProfessionals } from "@/components/project/credited-professionals"
import { RelatedProjects } from "@/components/project/related-projects"
import { SimilarProjects } from "@/components/project/similar-projects"
import { ProjectStructuredData } from "@/components/project-structured-data"
import { TrackProjectView } from "@/components/track-view"
import { createServerSupabaseClient, createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { isEntitledNow } from "@/lib/subscriptions/get-company-subscription"
import { isProjectRow } from "@/lib/supabase/type-guards"
import { getSiteUrl } from "@/lib/utils"
import { projectDetailTitle, projectDetailDescription } from "@/lib/seo/copy"
import { spaceLabelSingular, typeLabelSingular } from "@/lib/type-labels"
import { spaceOrderFor } from "@/lib/spaces"
import { locales, defaultLocale, localeSegment, hreflangOf } from "@/i18n/config"
import { resolveHub, getHubProjects, getHubs, hubCopy, CITY_DENYLIST } from "@/lib/project-hubs"
import { fetchDiscoverProjects } from "@/lib/projects/queries"
import { HubPage } from "@/components/project/hub-page"

const PREVIEW_PARAM = "preview"

const isUuid = (value?: string | null): value is string =>
  !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

async function resolveRedirect(slug: string, supabase: any, visited = new Set<string>()): Promise<string> {
  if (visited.has(slug)) {
    console.error(`Circular redirect detected: ${Array.from(visited).join(' -> ')} -> ${slug}`)
    return Array.from(visited)[0] || slug
  }

  visited.add(slug)

  if (visited.size > 10) {
    console.error(`Redirect chain too long: ${Array.from(visited).join(' -> ')}`)
    return Array.from(visited)[0] || slug
  }

  const { data, error } = await supabase
    .from('project_redirects')
    .select('new_slug')
    .eq('old_slug', slug)
    .maybeSingle()

  if (error || !data?.new_slug) {
    return slug
  }

  return resolveRedirect(data.new_slug, supabase, visited)
}

type PageProps = {
  params: { slug: string; locale: string }
  searchParams?: { [key: string]: string | string[] | undefined }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const resolvedParams = await params
  setRequestLocale(resolvedParams.locale)
  const supabase = await createServerSupabaseClient()

  const finalSlug = await resolveRedirect(resolvedParams.slug, supabase)

  // A hub claiming a redirected-away slug outranks the redirect: when a
  // project vacates a slug that doubles as a hub (e.g. "townhouse"), the
  // hub takes the URL and the redirect row only covers non-hub slugs.
  const hubOverride = finalSlug !== resolvedParams.slug ? await resolveHub(resolvedParams.slug) : null

  const { data: project } = hubOverride
    ? { data: null }
    : await supabase
        .from("projects")
        .select("id, title, description, translations, seo_title, seo_description, slug, building_type, address_city, country_code")
        .eq("slug", finalSlug)
        .maybeSingle()

  if (!project) {
    // Hub fallback: /projects/{slug} doubles as the URL level for
    // programmatic hub pages (city / scope). Project slugs win; a slug
    // with no project may still be a qualifying hub.
    const hub = hubOverride ?? await resolveHub(finalSlug)
    if (hub) {
      const hubLocale = resolvedParams.locale ?? "en"
      const copy = hubCopy(hub, hubLocale)
      const hubBase = getSiteUrl()
      const hubCanonical = `${hubBase}/${localeSegment(hubLocale)}/projects/${hub.slug}`
      return {
        title: copy.metaTitle,
        description: copy.description,
        alternates: {
          canonical: hubCanonical,
          languages: {
            ...Object.fromEntries(locales.map((l) => [hreflangOf(l), `${hubBase}/${localeSegment(l)}/projects/${hub.slug}`])),
            "x-default": `${hubBase}/${localeSegment(defaultLocale)}/projects/${hub.slug}`,
          },
        },
        openGraph: { title: copy.metaTitle, description: copy.description, url: hubCanonical, type: "website" },
        // Een redactionele ruimtehub zonder projecten bestaat wel (menu,
        // cirkels) maar hoeft nog niet in de index.
        ...(hub.count === 0 ? { robots: { index: false, follow: true } } : {}),
      }
    }
    const t = await getTranslations("project_detail")
    return {
      title: { absolute: t("not_found_title") },
      description: t("not_found_description")
    }
  }

  // Buitenlands, of van een buitenlands bureau: niet in Google tot het land
  // live is (lib/seo/live-countries.ts). De deeplink blijft werken.
  const hiddenFromSearch = await isHiddenProject(supabase, project.id, (project as { country_code?: string | null }).country_code)

  const metaLocale = resolvedParams.locale ?? "en"
  const localizedMetaTitle = getProjectTranslation(project, "title", metaLocale) || project.title
  const localizedMetaDesc = getProjectTranslation(project, "description", metaLocale) || project.description

  // Append the project-owner credit ("by Marco van Veldhuizen" / "door …") to
  // the page title. The owner is the company on the project_professionals row
  // with is_project_owner = true — same source the JSON-LD `author` field uses,
  // so structured data and the visible title always match. seo_title is an
  // admin-set override; when it's present, it wins as-is — no auto-credit.
  let ownerName: string | null = null
  const { data: ownerRow } = await supabase
    .from("project_professionals")
    .select("companies(name)")
    .eq("project_id", project.id)
    .eq("is_project_owner", true)
    .maybeSingle()
  ownerName = ((ownerRow as { companies?: { name?: string | null } | null } | null)?.companies?.name) ?? null
  // De vermelding van het bureau verhuist naar de OMSCHRIJVING; de
  // titel draagt nu het bouwtype en de plaats — de twee dingen waarop
  // gezocht wordt. "Villa Mel door Studio Piet Boon" zei wie het maakte
  // tegen iemand die het bureau nog niet kent; "Villa Mel —
  // nieuwbouwvilla in Bloemendaal" zegt wat het is.
  const titleBase = project.seo_title?.trim() || localizedMetaTitle
  const placeRaw = project.address_city?.trim() || null
  const place = placeRaw && !CITY_DENYLIST.has(placeRaw.toLowerCase().replace(/\s+/g, "-"))
    ? placeRaw
    : null
  const title = project.seo_title?.trim()
    ? titleBase
    : projectDetailTitle(metaLocale, {
        name: titleBase,
        type: typeLabelSingular(project.building_type, metaLocale),
        place,
      })

  // De zelfgeschreven projecttekst afgekapt op 155 tekens eindigde
  // midden in een zin, met "…" als belofte. Deze noemt het bureau en
  // de drie dingen die elke Arco-pagina belooft, in dezelfde volgorde
  // als de eyebrow op de homepage. seo_description blijft winnen: dat
  // is een bewuste ingreep van een redacteur.
  const description = project.seo_description?.trim() ||
    projectDetailDescription(metaLocale, { firm: ownerName })

  const baseUrl = getSiteUrl()
  // Self-canonicalize per locale. The unprefixed URL 307-redirects to the
  // default locale, and a canonical that points at a redirect is ignored
  // by Google — both locale variants then get indexed independently and
  // the same project shows twice in results. x-default points at the
  // default-locale URL (a real 200), matching the bare-URL redirect.
  const canonical = project.slug ? `${baseUrl}/${localeSegment(metaLocale)}/projects/${project.slug}` : undefined
  const xDefault = project.slug ? `${baseUrl}/${localeSegment(defaultLocale)}/projects/${project.slug}` : undefined
  const languages = project.slug
    ? Object.fromEntries(
        locales.map((l) => [hreflangOf(l), `${baseUrl}/${localeSegment(l)}/projects/${project.slug}`])
      )
    : undefined

  return {
    title: { absolute: title },
    description,
    ...(hiddenFromSearch ? { robots: { index: false, follow: false } } : {}),
    alternates: {
      canonical,
      ...(languages
        ? { languages: { ...languages, "x-default": xDefault } }
        : {}),
    },
    openGraph: {
      type: 'article',
      title,
      description,
      url: canonical,
      // og:image is provided by opengraph-image.tsx co-located with this
      // route — omit `images` here so Next.js doesn't emit two <meta
      // property="og:image"> tags.
    }
  }
}

export default async function ProjectDetailPage({ params, searchParams }: PageProps) {
  const resolvedParams = await params
  // Required for next-intl on a page with `revalidate` set — without this,
  // getTranslations() in nested server components (RelatedProjects,
  // SimilarProjects, etc.) silently falls back to the default locale (nl)
  // and section headers render in Dutch on /en/ URLs.
  setRequestLocale(resolvedParams.locale)
  const t = await getTranslations("project_detail")
  const resolvedSearchParams = await searchParams
  const supabase = await createServerSupabaseClient()

  // Resolve redirects — unless a hub owns the original slug (see
  // generateMetadata): then the hub renders at this URL and the redirect
  // row only serves as history for non-hub slugs.
  const finalSlug = await resolveRedirect(resolvedParams.slug, supabase)
  const hubOverride = finalSlug !== resolvedParams.slug ? await resolveHub(resolvedParams.slug) : null
  if (finalSlug !== resolvedParams.slug && !hubOverride) {
    redirect(`/projects/${finalSlug}`)
  }

  // Fetch project (try slug first, then ID for admin preview)
  const [{ data: authData }, projectResult] = await Promise.all([
    supabase.auth.getUser(),
    supabase
      .from("projects")
      .select("*")
      .eq("slug", finalSlug)
      .maybeSingle(),
  ])

  let project = projectResult.data

  // If not found by slug, try by ID (for admin preview of projects without a slug)
  if (!project && isUuid(finalSlug)) {
    const { data: projectById } = await supabase
      .from("projects")
      .select("*")
      .eq("id", finalSlug)
      .maybeSingle()
    project = projectById
  }

  if (hubOverride || !project || !isProjectRow(project)) {
    // Hub fallback — see generateMetadata. Renders the fully server-side
    // hub page (breadcrumb, H1, grid, sibling links) for qualifying
    // city / scope slugs; everything else 404s as before.
    const hub = hubOverride ?? await resolveHub(finalSlug)
    if (hub) {
      const hubLocale = resolvedParams.locale ?? "en"
      const [hubProjects, allHubsSet] = await Promise.all([
        getHubProjects(hub),
        getHubs(),
      ])
      const allHubs = [...allHubsSet.cities, ...allHubsSet.scopes, ...allHubsSet.types, ...allHubsSet.combos, ...allHubsSet.provinces, ...allHubsSet.spaces]
      // Server-side pre-filter: the feed is built FROM the hub's own id
      // set, so the crawled HTML contains exactly the hub's projects
      // (first page of them, seeded-shuffled like discover). Previously
      // this intersected the hub set with the first page of the GLOBAL
      // feed — under the seeded shuffle that made hub grids a random
      // subset that changed size on every reload.
      const initialProjects = await fetchDiscoverProjects(hubLocale, undefined, {
        projectIds: hubProjects.map((p) => p.id).filter((id): id is string => Boolean(id)),
        includePartial: String(hub.kind).startsWith("space"),
      })
      // Called as a plain async function (valid for server components) —
      // sidesteps a TS2786 false positive on async-component JSX.
      return await HubPage({
        hub,
        allHubs,
        initialProjects,
        locale: hubLocale,
      })
    }
    notFound()
  }

  // Locale-aware title and description
  const locale = resolvedParams.locale ?? "en"
  const localizedTitle = getProjectTranslation(project, "title", locale) || project.title
  const localizedDescription = getProjectTranslation(project, "description", locale) || project.description
  const localizedSeoBody = getProjectTranslation(project, "seo_body", locale) || null

  // Check permissions
  const previewRequested = Boolean(resolvedSearchParams?.[PREVIEW_PARAM])
  const isPublished = project.status === "published"
  const user = authData?.user ?? null
  const isOwner = user && project.client_id === user.id

  let isAdmin = false
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("user_types")
      .eq("id", user.id)
      .maybeSingle()
    isAdmin = profile?.user_types?.includes("admin") || false
  }

  // For an unpublished row, visibility IS the authorisation: this page
  // reads through the session-scoped client, and RLS only returns an
  // unpublished project to its client, an admin, or a team editor of
  // the owning company — exactly the set allowed to preview. The
  // client_id check alone rejected team members and company owners the
  // permissions model already trusts to edit the project. Published
  // pages keep the stricter rule: their preview mode also shows
  // pending credits, which is not for arbitrary visitors.
  const canPreview = previewRequested && (isOwner || isAdmin || !isPublished)
  if (!isPublished && !canPreview) {
    notFound()
  }

  // Fetch related data
  const [photosResult, professionalsResult, featuresResult, photographerResult] = await Promise.all([
    supabase
      .from("project_photos")
      .select("id, url, caption, alt_text, feature_id, is_primary, order_index, width, height, focus_x, focus_y")
      .eq("project_id", project.id)
      .order("is_primary", { ascending: false })
      .order("order_index", { ascending: true }),
    (() => {
      let q = supabase
        .from("project_professionals")
        .select(`
          id,
          invited_service_category_ids,
          status,
          professional_id,
          company_id,
          is_project_owner,
          companies!inner(id, name, slug, status, owner_id, logo_url, primary_service_id, services_offered, audience)
        `)
        .eq("project_id", project.id)
        .not("company_id", "is", null)
        // Photographers (audience='pro') are surfaced via the dedicated
        // spec-bar credit (see photographerResult below). Hide them from
        // the Credited professionals section so they don't double up.
        .neq("companies.audience", "pro")
      if (canPreview) {
        // Preview mirrors the LIVE page: invited credits included — a
        // preview that hides tomorrow's credits misrepresents the page
        // it exists to show (an owner looking for a tagged colleague
        // concluded the credit was lost). Only the deactivated-company
        // filter stays live-only, so an owner can still preview around
        // a deactivated collaborator.
        q = q.or("status.in.(live_on_page,listed,invited),is_project_owner.eq.true")
      } else {
        q = q.in("status", ["live_on_page", "listed", "invited"]).neq("companies.status", "deactivated")
      }
      return q
    })(),
    supabase
      .from("project_features")
      .select("id, space:spaces!space_id(slug)")
      .eq("project_id", project.id)
      .not("space_id", "is", null),
    // Photographer credit. Separate from the main professionals query because
    // photographers should appear in the specs bar regardless of company
    // status — unclaimed photographers still get a name shown (plain text);
    // only once their company is `listed` does the name become a link to
    // /photographers/[slug]. Filtering on companies.audience = 'pro' picks
    // them out without binding to the photographer category UUID.
    supabase
      .from("project_professionals")
      .select(`
        id,
        company_id,
        companies!inner(id, name, slug, status, audience)
      `)
      .eq("project_id", project.id)
      .eq("companies.audience", "pro")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle()
  ])

  const photos = photosResult.data ?? []
  const professionals = professionalsResult.data ?? []

  // Block access if the project owner's company has "unclaimed" status (not yet visible)
  if (!canPreview) {
    const ownerPro = professionals.find((p: any) => p.is_project_owner)
    const ownerCompanyStatus = (ownerPro?.companies as any)?.status
    if (ownerCompanyStatus === "unclaimed") {
      notFound()
    }
  }

  // Build feature_id → space slug map
  const featureSpaceMap = new Map<string, string>()
  for (const f of featuresResult.data ?? []) {
    const slug = (f.space as any)?.slug
    if (slug) featureSpaceMap.set(f.id, slug)
  }

  // Enrich photos with space slug and collect unique spaces
  // Volgorde per sector: public heeft zijn eigen ruimtes (lobby, restaurant, …).
  const spaceOrder = spaceOrderFor((project as { sector?: string | null }).sector)
  const spaceOrderMap = new Map(spaceOrder.map((slug, idx) => [slug, idx]))
  const enrichedPhotos = photos
    .map(p => ({
      ...p,
      space: p.feature_id ? featureSpaceMap.get(p.feature_id) ?? null : null,
    }))
    .sort((a, b) => {
      const orderA = a.space ? (spaceOrderMap.get(a.space) ?? 999) : 999
      const orderB = b.space ? (spaceOrderMap.get(b.space) ?? 999) : 999
      if (orderA !== orderB) return orderA - orderB
      return (a.order_index ?? 0) - (b.order_index ?? 0)
    })
  const spaceSet = new Set(
    enrichedPhotos.map(p => p.space).filter((s): s is string => Boolean(s))
  )
  // In de volgorde van de sector; een ruimte buiten die lijst achteraan
  // (vóór "other"), zodat geen enkele getagde foto zonder pil blijft.
  const uniqueSpaces = [
    ...spaceOrder.filter((slug) => slug !== "other" && spaceSet.has(slug)),
    ...Array.from(spaceSet).filter((slug) => slug !== "other" && !spaceOrder.includes(slug)),
    ...(spaceSet.has("other") ? ["other"] : []),
  ]
  // When there are tagged spaces, assign untagged photos to "other" so they group under the Other pill
  const hasUntagged = enrichedPhotos.some(p => !p.space)
  if (uniqueSpaces.length > 0 && hasUntagged) {
    uniqueSpaces.push("other")
    for (const p of enrichedPhotos) {
      if (!p.space) p.space = "other"
    }
  }

  // Merk-stippen per foto (migratie 317), voor de lightbox.
  const brandTagsByPhoto = await getPhotoBrandTags(enrichedPhotos.map((p) => p.id), isAdmin)
  const photosWithTags = enrichedPhotos.map((p) => ({ ...p, brandTags: brandTagsByPhoto.get(p.id) ?? [] }))

  // Get categories for professionals
  const categoryIds = Array.from(new Set(
    professionals.flatMap(p => {
      const invited = (p.invited_service_category_ids as string[] | null) ?? []
      if (invited.length > 0) return invited
      // Include company's primary service or first services_offered as fallback
      const company = p.companies as any
      if (company?.primary_service_id) return [company.primary_service_id]
      if (company?.services_offered?.length) return [company.services_offered[0]]
      return []
    })
  ))

  const { data: categories } = categoryIds.length > 0
    ? await supabase
        .from("categories")
        // slug drives the service icon shown when a company has no logo.
        .select("id, name, slug, sort_order")
        .in("id", categoryIds)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("name", { ascending: true })
    : { data: [] }

  const categoryMap = new Map(categories?.map(c => [c.id, c.name]) ?? [])
  const categorySlugMap = new Map(categories?.map(c => [c.id, (c as { slug?: string | null }).slug ?? null]) ?? [])
  // sort_order map for ordering services like the admin table
  const categorySortOrder = new Map(categories?.map((c, i) => [c.id, i]) ?? [])

  // Get company project counts and photos
  const companyIds = professionals
    .map(p => p.company_id)
    .filter((id): id is string => Boolean(id))

  // Which of these companies is on Pro.
  //
  // One query for all of them rather than a flag denormalised onto
  // companies: a column would need keeping in sync by every webhook
  // that touches a subscription, and a stale one decides in public
  // whether a credit is a link. Asked here it cannot drift.
  //
  // Read with the service role because a subscription is not public
  // data and RLS rightly refuses an anonymous reader. Only the
  // statuses leave this function, never a customer or an amount.
  const [{ data: projectCounts }, { data: companyPhotos }, { data: subscriptionRows }] = await Promise.all([
    companyIds.length > 0
      ? supabase
          .from("project_professionals")
          .select("company_id, project_id, projects!inner(status)")
          .in("company_id", companyIds)
          .eq("projects.status", "published")
          // The same credits the company's own page shows, and no
          // others. Counting every credit meant the card promised
          // projects that are not there once you follow the link:
          // invitations nobody answered, credits the professional keeps
          // off their page, and projects they have since left.
          .eq("status", "live_on_page")
      : Promise.resolve({ data: [] }),
    companyIds.length > 0
      ? supabase
          .from("company_photos")
          .select("company_id, url, is_cover, order_index")
          .in("company_id", companyIds)
          .order("is_cover", { ascending: false })
          .order("order_index", { ascending: true })
      : Promise.resolve({ data: [] }),
    companyIds.length > 0
      ? createServiceRoleSupabaseClient()
          .from("subscriptions" as never)
          .select("company_id, status, collection_pending_until")
          .in("company_id" as never, companyIds as never)
      : Promise.resolve({ data: [] }),
  ])

  const proCompanyIds = new Set(
    ((subscriptionRows ?? []) as {
      company_id?: string | null
      status?: string | null
      collection_pending_until?: string | null
    }[])
      .filter((row) => isEntitledNow(row.status, row.collection_pending_until))
      .map((row) => row.company_id)
      .filter((id): id is string => Boolean(id)),
  )

  // Count unique projects per company
  const companyProjectCounts = new Map<string, Set<string>>()
  projectCounts?.forEach(row => {
    if (row.company_id && row.project_id) {
      if (!companyProjectCounts.has(row.company_id)) {
        companyProjectCounts.set(row.company_id, new Set())
      }
      companyProjectCounts.get(row.company_id)!.add(row.project_id)
    }
  })

  // Get company logos
  const companyLogoMap = new Map<string, string>()
  companyPhotos?.forEach(photo => {
    if (photo.company_id && photo.url && !companyLogoMap.has(photo.company_id)) {
      companyLogoMap.set(photo.company_id, photo.url)
    }
  })

  // A credit links to a company page when that page would actually show
  // this project.
  //
  // Two conditions, and the second is the one that was missing. A page
  // has to exist at all: claimed, slugged, and not hidden — an unlisted
  // company keeps its credits but they stop being doors. And the
  // project has to be ON that page, which is the same `live_on_page`
  // the company page itself filters by.
  //
  // Without the second, a free company's credits all led to a page
  // that showed one of them: follow the link from any of the others and
  // the project you came for is not there, and neither is any
  // explanation. It is also what the free allowance is FOR — with one
  // place on the page, one credit is a working link and the rest are
  // plain text, which is the limit made visible rather than counted.
  //
  // Pro lifts the second condition rather than satisfying it. A paying
  // company has a full portfolio behind its name, so the page is worth
  // reaching even from a credit it has deliberately taken off there —
  // the visitor finds a body of work rather than a dead end, which is
  // not true of a free page holding one project.
  //
  // It does not lift the third. Whatever the plan, a credit nobody has
  // accepted stays plain text.
  //
  // Owners are not special here, though it looks as if they should be:
  // the company page shows owned and credited work through the same
  // filter, so an owner whose own project sits at `listed` does not
  // have it on their page either, and their credit should not pretend
  // otherwise.
  const hasCompanyPage = (p: typeof professionals[number]) => Boolean(
    (p.companies as any)?.owner_id
    && (p.companies as any)?.slug
    && ["listed", "prospected"].includes(String((p.companies as any)?.status))
    // An unanswered invitation is never a link, on any plan. The
    // project owner put the name there; the company has not yet agreed
    // to it, and a link is the difference between naming someone and
    // sending readers to them on their behalf.
    && String(p.status) !== "invited"
    && (proCompanyIds.has(String(p.company_id)) || String(p.status) === "live_on_page"),
  )

  /**
   * The services a credit is actually shown under.
   *
   * Invited services when it has any, otherwise the company's own. The
   * eyebrow already fell back this way and the sort did not, so a
   * credit reading "Aannemer" scored 999 and landed behind every named
   * service — two contractors on one project, separated by a furniture
   * maker, each sorted by a different idea of what they do.
   */
  const effectiveServiceIds = (p: typeof professionals[number]): string[] => {
    const invited = (p.invited_service_category_ids as string[] | null) ?? []
    if (invited.length > 0) return invited
    const company = p.companies as any
    if (company?.primary_service_id) return [company.primary_service_id]
    if (company?.services_offered?.length) return [company.services_offered[0]]
    return []
  }

  // Format professionals data for components — project owner first
  const formattedProfessionals = professionals
    .sort((a, b) => {
      // Owner always first
      const aOwner = a.is_project_owner ? 1 : 0
      const bOwner = b.is_project_owner ? 1 : 0
      if (aOwner !== bOwner) return bOwner - aOwner
      // Then companies with a page on Arco. They are the only credits a
      // reader can follow through to, so they lead — the grid's first
      // cells are the ones that go somewhere.
      const aPage = hasCompanyPage(a) ? 1 : 0
      const bPage = hasCompanyPage(b) ? 1 : 0
      if (aPage !== bPage) return bPage - aPage
      // Then sort by primary service order
      const aServices = effectiveServiceIds(a)
      const bServices = effectiveServiceIds(b)
      const aOrder = Math.min(...aServices.map(id => categorySortOrder.get(id) ?? 999), 999)
      const bOrder = Math.min(...bServices.map(id => categorySortOrder.get(id) ?? 999), 999)
      return aOrder - bOrder
    })
    .map(p => {
      const serviceIds = effectiveServiceIds(p)
      // categories.name is stored in English, so the credit eyebrow has to
      // be translated for display — keyed on the slug, falling back to the
      // English name for a category with no translation yet.
      const serviceCategories = serviceIds
        .slice()
        .sort((a, b) => (categorySortOrder.get(a) ?? 999) - (categorySortOrder.get(b) ?? 999))
        .map(sid => {
          const name = categoryMap.get(sid)
          if (!name) return null
          return translateProfessionalService(categorySlugMap.get(sid) ?? name, locale) ?? name
        })
        .filter((name): name is string => Boolean(name))
      return {
        id: p.id,
        companyId: p.company_id,
        companyName: p.companies?.name ?? t("unknown"),
        companySlug: (p.companies as any)?.slug ?? null,
        serviceCategory: serviceCategories.length > 0 ? serviceCategories.join(" · ") : t("service"),
        serviceCategories,
        logo: p.companies?.logo_url ?? (p.company_id ? companyLogoMap.get(p.company_id) ?? null : null),
        projectsCount: p.company_id ? (companyProjectCounts.get(p.company_id)?.size ?? 0) : 0,
        isProjectOwner: Boolean(p.is_project_owner),
        // Primary service slug — the icon stands in for a missing logo,
        // so it says what they DO rather than showing dead initials.
        serviceSlug: serviceIds.length > 0 ? categorySlugMap.get(serviceIds[0]) ?? null : null,
        hasPage: hasCompanyPage(p),
      }
    })

  // Build structured-data inputs: split owner from contributors. The owner
  // becomes the JSON-LD `author`; everyone else becomes a `contributor` with
  // `roleName` from their primary service category.
  const structuredOwner = formattedProfessionals.find((p) => p.isProjectOwner) ?? null
  const structuredContributors = formattedProfessionals
    .filter((p) => !p.isProjectOwner)
    .map((p) => ({
      companySlug: p.companySlug,
      companyName: p.companyName,
      roleName: p.serviceCategories[0] ?? null,
    }))

  // The "more from this owner" rail uses the actual project owner
  // (is_project_owner = true), not a string-match for "architect" — earlier
  // we matched the first credit whose category contained "architect", which
  // silently broke the rail for any project owned by an interior designer
  // or contractor. The cross-architect "Similar projects" section below
  // covers cross-studio discovery.
  const projectOwner =
    formattedProfessionals.find((p) => p.isProjectOwner) ?? formattedProfessionals[0]

  // The owner's name is always shown; whether it is a link follows the
  // same rule as every credit below it. Read raw, companySlug pointed
  // at a page that may be hidden, or that does not carry this project
  // — and the attribution under a title is the most prominent link on
  // the page to have that be untrue.
  const ownerHref = projectOwner?.hasPage ? projectOwner.companySlug ?? null : null

  // "More from this owner": up to 3 other published projects from the same owning company.
  // `count: 'exact'` returns the total matching rows so we can show the
  // "View all →" link only when there are more than the 3 rendered here.
  const { data: relatedProjects, count: relatedProjectsTotal } = projectOwner?.companyId
    ? await supabase
        .from("project_professionals")
        .select(`
          project_id,
          projects!inner(
            id,
            slug,
            title,
            translations,
            address_city,
            project_year,
            project_type_category_id
          )
        `, { count: "exact" })
        .eq("company_id", projectOwner.companyId)
        .eq("projects.status", "published")
        .neq("project_id", project.id)
        .limit(3)
    : { data: [], count: 0 }

  // "Similar projects from other studios": same building type when known,
  // same country, by a *different* owning company. Cap at 6 and dedupe
  // against relatedProjects so we never show the same project in both rails.
  const sameOwnerProjectIds = new Set(
    (relatedProjects ?? []).map((r: any) => r.project_id).filter(Boolean) as string[],
  )
  const excludeProjectIds = [project.id, ...sameOwnerProjectIds]
  const similarBuildingType = project.project_type_category_id
  const similarCountry = project.address_country
  let similarProjects: Array<{
    id: string
    slug: string | null
    title: string
    translations: Record<string, any> | null
    address_city: string | null
    project_type_category_id: string | null
  }> = []
  if (similarBuildingType || similarCountry) {
    let q = supabase
      .from("projects")
      .select("id, slug, title, translations, address_city, project_type_category_id")
      .eq("status", "published")
      .not("slug", "is", null)
      .not("id", "in", `(${excludeProjectIds.join(",")})`)
      .limit(24) // overshoot — we'll rank by city + filter same-owner in JS and slice to 6
    if (similarBuildingType) q = q.eq("project_type_category_id", similarBuildingType)
    if (similarCountry) q = q.eq("address_country", similarCountry)
    const { data } = await q
    // Projecten van bureaus uit landen die niet live zijn staan niet in deze
    // rij (lib/seo/live-countries.ts): dit is een link vanaf een pagina die
    // Google wel leest. Admins zien ze wel.
    const hiddenIds = isAdmin ? new Set<string>() : await fetchHiddenProjectIds(supabase)
    similarProjects = ((data ?? []) as typeof similarProjects).filter((p) => !hiddenIds.has(p.id))
    // Same-city projects first: more relevant to the visitor and gives
    // internal links local anchor context ("also in Bussum") that the
    // hub-page structure builds on.
    const ownCity = (project.address_city ?? "").trim().toLowerCase()
    if (ownCity) {
      similarProjects.sort((a, b) => {
        const aSame = (a.address_city ?? "").trim().toLowerCase() === ownCity ? 0 : 1
        const bSame = (b.address_city ?? "").trim().toLowerCase() === ownCity ? 0 : 1
        return aSame - bSame
      })
    }
  }

  // Filter out projects belonging to the same owning company (so this rail
  // is purely cross-studio). We need each candidate's owner company_id.
  const similarCandidateIds = similarProjects.map((p) => p.id)
  const ownerByProjectId = new Map<string, string | null>()
  if (similarCandidateIds.length > 0) {
    const { data: owners } = await supabase
      .from("project_professionals")
      .select("project_id, company_id")
      .in("project_id", similarCandidateIds)
      .eq("is_project_owner", true)
    for (const row of owners ?? []) {
      if (row.project_id) ownerByProjectId.set(row.project_id, row.company_id ?? null)
    }
  }
  similarProjects = similarProjects
    .filter((p) => ownerByProjectId.get(p.id) !== projectOwner?.companyId)
    .slice(0, 6)

  // Get cover photos for both rails in one query
  const relatedProjectIds = relatedProjects?.map((r) => r.project_id).filter(Boolean) ?? []
  const similarProjectIds = similarProjects.map((p) => p.id)
  const allRailIds = Array.from(new Set([...relatedProjectIds, ...similarProjectIds])).filter(Boolean) as string[]
  const { data: railPhotos } = allRailIds.length > 0
    ? await supabase
        .from("project_photos")
        .select("project_id, url, is_primary, order_index")
        .in("project_id", allRailIds)
        .order("is_primary", { ascending: false })
        .order("order_index", { ascending: true })
    : { data: [] }

  // First photo per project_id wins (already sorted by is_primary desc, order_index asc)
  const relatedPhotoMap = new Map<string, string>()
  for (const p of railPhotos ?? []) {
    if (p.project_id && p.url && !relatedPhotoMap.has(p.project_id)) {
      relatedPhotoMap.set(p.project_id, p.url)
    }
  }

  const coverPhoto = photos.find(p => p.is_primary) ?? photos[0]
  // Hero: de cover als die liggend is, anders de eerste liggende foto
  // (lib/projects/hero-photo). Kaarten en delen houden de cover.
  const heroPhoto = pickHeroPhoto(
    coverPhoto as (typeof coverPhoto & { width?: number | null; height?: number | null }) | undefined,
    [...photos].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)) as Array<typeof coverPhoto & { width?: number | null; height?: number | null }>,
  )

  // Resolve UUIDs → human-readable names
  // Type: edit page saves to project_type_category_id (UUID → categories table)
  // Scope: edit page saves to project_type (plain string like "New Build")
  // Style: stored as UUID in style_preferences → project_taxonomy_options table
  const typeId = project.project_type_category_id
  const styleIds = (Array.isArray(project.style_preferences) ? project.style_preferences : []).filter(isUuid)

  const relatedCategoryIds = (relatedProjects ?? [])
    .map((r) => r.projects.project_type_category_id)
    .filter(isUuid)
  const similarCategoryIds = similarProjects
    .map((p) => p.project_type_category_id)
    .filter(isUuid)

  const uuidsToResolve = {
    categories: [...[typeId].filter(isUuid), ...relatedCategoryIds, ...similarCategoryIds],
    taxonomy: styleIds,
  }

  const [{ data: resolvedCategories }, { data: resolvedTaxonomy }] = await Promise.all([
    uuidsToResolve.categories.length > 0
      ? supabase.from("categories").select("id, name, slug").in("id", uuidsToResolve.categories)
      : Promise.resolve({ data: [] as { id: string; name: string; slug: string | null }[] }),
    uuidsToResolve.taxonomy.length > 0
      ? supabase.from("project_taxonomy_options").select("id, name, slug, taxonomy_type").in("id", uuidsToResolve.taxonomy)
      : Promise.resolve({ data: [] as { id: string; name: string; slug: string | null; taxonomy_type: string | null }[] }),
  ])

  // Prefer the slug so translateCategoryName / translateProjectStyle can
  // resolve a Dutch label; fall back to the English name when the slug
  // isn't in our curated translation map.
  const nameMap = new Map<string, string>()
  for (const row of resolvedCategories ?? []) {
    const translated = translateCategoryName(row.slug ?? row.name, locale)
    nameMap.set(row.id, translated ?? row.name)
  }
  for (const row of resolvedTaxonomy ?? []) {
    const translated = row.taxonomy_type === "project_style"
      ? translateProjectStyle(row.slug ?? row.name, locale)
      : null
    nameMap.set(row.id, translated ?? row.name)
  }

  const resolveName = (value: string | null | undefined): string | null => {
    if (!value) return null
    if (isUuid(value)) return nameMap.get(value) ?? null
    // Non-UUID value stored directly on project.project_type — e.g. historical
    // "Extension" / "Villa" display strings. Try the category translator first
    // so NL visitors see a translated label; otherwise pass through.
    return translateCategoryName(value, locale) ?? value
  }

  const formattedRelatedProjects = relatedProjects?.map((r) => ({
    id: r.projects.id,
    slug: r.projects.slug,
    title:
      getProjectTranslation(
        { title: r.projects.title, translations: (r.projects as any).translations },
        "title",
        locale,
      ) || r.projects.title,
    location: r.projects.address_city,
    projectType: resolveName(r.projects.project_type_category_id) ?? null,
    imageUrl: relatedPhotoMap.get(r.project_id) ?? null,
  })) ?? []

  const formattedSimilarProjects = similarProjects.map((p) => ({
    id: p.id,
    slug: p.slug,
    title:
      getProjectTranslation(
        { title: p.title, translations: p.translations },
        "title",
        locale,
      ) || p.title,
    location: p.address_city,
    projectType: resolveName(p.project_type_category_id) ?? null,
    imageUrl: relatedPhotoMap.get(p.id) ?? null,
  }))

  // Photographer credit for the specs bar. isLive controls whether the name
  // links to /photographers/[slug] (only once the company is fully listed) or
  // renders as plain text.
  const photographerCompany = (photographerResult?.data as any)?.companies ?? null
  const photographerCredit = photographerCompany
    ? {
        name: photographerCompany.name as string,
        slug: (photographerCompany.slug as string | null) ?? null,
        isLive: photographerCompany.status === "listed",
      }
    : null

  // Type from project_type_category_id, falling back to project_type if it's a UUID
  const resolvedType = resolveName(typeId) ?? resolveName(project.project_type)
  // Scope from project_type — canonicalise to a slug so SpecificationsBar
  // can render a locale-aware label (lib/project-translations.ts).
  // canonicalizeScope accepts either the display string currently in DB or
  // the canonical slug, so this works without a data migration.
  const resolvedScope = canonicalizeScope(project.project_type)
  // Deelproject: de primaire ruimte (Tuin, Keuken) staat in het scopevak;
  // het type is context en verschijnt alleen als het is ingevuld.
  const isPartial = (project as { kind?: string | null }).kind === "partial"
  const primarySpaceId = (project as { primary_space_id?: string | null }).primary_space_id ?? null
  let partialScopeLabel: string | null = null
  if (isPartial && primarySpaceId) {
    const { data: primarySpace } = await supabase.from("spaces").select("slug").eq("id", primarySpaceId).maybeSingle()
    partialScopeLabel = spaceLabelSingular(primarySpace?.slug ?? null, locale)
  }
  const rawStyle = Array.isArray(project.style_preferences) ? project.style_preferences[0] : null
  const resolvedStyle = rawStyle && isUuid(rawStyle)
    ? nameMap.get(rawStyle) ?? null
    : translateProjectStyle(rawStyle, locale) ?? rawStyle

  return (
    <>
      <TrackProjectView projectId={project.id} slug={project.slug ?? finalSlug} />
      <ProjectStructuredData
        project={{
          id: project.id,
          title: localizedTitle,
          description: localizedDescription,
          slug: project.slug,
          createdAt: project.created_at,
          updatedAt: project.updated_at,
          locale,
          type: resolvedType,
          // Structured data (JSON-LD) stays in English for SEO — Google's
          // knowledge graph indexes English-first. Feed the English label,
          // not the canonical slug.
          scope: translateScope(resolvedScope, "en"),
          style: resolvedStyle,
          location: {
            city: project.address_city,
            region: project.address_region,
            country: project.address_country,
            latitude: project.latitude,
            longitude: project.longitude,
            shareExactLocation: project.share_exact_location,
          },
        }}
        photos={enrichedPhotos.map((p) => ({
          url: p.url,
          altText: p.alt_text,
          caption: p.caption,
          width: p.width,
          height: p.height,
        }))}
        owner={
          structuredOwner
            ? {
                companySlug: structuredOwner.companySlug,
                companyName: structuredOwner.companyName,
                roleName: structuredOwner.serviceCategories[0] ?? null,
              }
            : null
        }
        contributors={structuredContributors}
        photographer={photographerCredit}
        relatedProjects={formattedRelatedProjects.map((rp) => ({
          slug: rp.slug,
          title: rp.title,
        }))}
      />

      <div className="min-h-screen bg-white">
        <Header />

        <ProjectHero imageUrl={heroPhoto?.url ?? null} alt={localizedTitle} photoCount={enrichedPhotos.length} brandTags={heroPhoto ? brandTagsByPhoto.get(heroPhoto.id) ?? [] : []} imageWidth={heroPhoto?.width ?? null} imageHeight={heroPhoto?.height ?? null} focus={focusFromRow(heroPhoto as { focus_x?: number | null; focus_y?: number | null } | undefined)} />

        <SubNav projectId={project.id} title={localizedTitle} subtitle={[resolvedType, project.address_city].filter(Boolean).join(" · ")} imageUrl={coverPhoto?.url ?? null} slug={project.slug} />

        {/*
          ── Details section ───────────────────────────────────────────────────
          id="details" is the scroll target for the SubNav "Details" link.
          It wraps ProjectHeader + SpecificationsBar only.
          PhotoTour lives in its own section below so #photo-tour scrolls
          independently.
        */}
        <div id="details" className="wrap" style={{ marginTop: '60px' }}>
          <ProjectHeader
            title={localizedTitle}
            architectName={projectOwner?.companyName ?? null}
            architectSlug={ownerHref}
            description={localizedDescription}
            seoBody={localizedSeoBody}
          />

          <SpecificationsBar
            // Stad, of de provincie voor projecten die alleen op
            // provincieniveau gelokaliseerd zijn — zelfde volgorde als
            // de detailsbalk in project edit.
            location={project.address_city || project.address_region}
            year={project.project_year}
            type={resolvedType}
            scope={isPartial ? null : resolvedScope}
            scopeLabel={partialScopeLabel}
            style={resolvedStyle}
            photographer={photographerCredit}
            venue={(project as { sector?: string | null }).sector === "public" && (project as { venue_name?: string | null }).venue_name
              ? {
                  label: venueLabel(resolvedType, locale),
                  name: (project as { venue_name?: string | null }).venue_name as string,
                  website: (project as { venue_website?: string | null }).venue_website ?? null,
                }
              : null}
          />
        </div>

        {/*
          ── Photos section ────────────────────────────────────────────────────
          PhotoTour already renders its own id="photo-tour" wrapper internally.
          The outer .wrap provides consistent horizontal padding.
        */}
        <div className="wrap" style={{ marginBottom: '60px' }}>
          <PhotoTour photos={photosWithTags} projectId={project.id} spaces={uniqueSpaces} />
        </div>

        <CreditedProfessionals professionals={formattedProfessionals} />

        {formattedRelatedProjects.length > 0 && (
          <RelatedProjects
            projects={formattedRelatedProjects}
            architectName={projectOwner?.companyName ?? t("this_architect")}
            architectSlug={ownerHref}
            // Only surface the "View all →" link when the owner has
            // more projects than the 3 we render here.
            hasMore={(relatedProjectsTotal ?? 0) > formattedRelatedProjects.length}
          />
        )}

        {formattedSimilarProjects.length > 0 && (
          <SimilarProjects projects={formattedSimilarProjects} />
        )}

        <Footer />
      </div>
    </>
  )
}
