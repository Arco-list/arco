import { isLiveCountryName } from "@/lib/countries"
import type { Metadata } from "next"
import { notFound, permanentRedirect } from "next/navigation"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { ProfessionalSubNav } from "@/components/professional/professional-sub-nav"
import { ProfessionalHeader } from "@/components/professional/professional-header"
import { ProfessionalSpecs } from "@/components/professional/professional-specs"
import { PhotographerSpecs } from "@/components/professional/photographer-specs"
import { ProfessionalProjects } from "@/components/professional/professional-projects"
import { ProfessionalBrands } from "@/components/professional/professional-brands"
import { ProfessionalLocations } from "@/components/professional/professional-locations"
import { fetchProfessionalDetail, fetchProfessionalMetadata } from "@/lib/professionals/queries"
import { TrackProfessionalView } from "@/components/track-view"
import { CompanyStructuredData } from "@/components/company-structured-data"
import { createServerSupabaseClient } from "@/lib/supabase/server"
import { isAdminUser } from "@/lib/auth-utils"
import { getSiteUrl } from "@/lib/utils"
import { locales, defaultLocale, localeSegment, hreflangOf } from "@/i18n/config"
import { resolveCompanyRedirect } from "@/lib/company-slug"
import { resolveProfessionalHub, getProfessionalHubs, proHubCopy } from "@/lib/professional-hubs"
import { proDetailDescription } from "@/lib/seo/copy"
import { fetchProDetailFacts } from "@/lib/seo/facts"
import { ProfessionalHubPage } from "@/components/professional/professional-hub-page"

type PageParams = {
  locale: string
  slug: string
}

export const revalidate = 300

export async function generateMetadata({ params }: { params: Promise<PageParams> }): Promise<Metadata> {
  const { slug: requestedSlug, locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations("professional_detail")
  // Resolve through company_redirects so metadata for renamed companies
  // points at the canonical URL, even if the visitor arrived via the old
  // slug. The page component below issues the actual 308 redirect.
  const supabase = await createServerSupabaseClient()
  const slug = await resolveCompanyRedirect(requestedSlug, supabase)
  // Locale meegeven: zonder dit valt de dienstnaam terug op Engels,
  // ook op de Nederlandse pagina.
  const professional = await fetchProfessionalMetadata(slug, { locale })

  if (!professional) {
    // Hub fallback — /professionals/{slug} doubles as the URL level for
    // programmatic hub pages (city / province / service). Company slugs
    // win; a slug with no company may still be a qualifying hub.
    const hub = await resolveProfessionalHub(slug)
    if (hub) {
      const copy = proHubCopy(hub, locale)
      const hubBase = getSiteUrl()
      const hubCanonical = `${hubBase}/${localeSegment(locale)}/professionals/${hub.slug}`
      return {
        title: copy.metaTitle,
        description: copy.description,
        alternates: {
          canonical: hubCanonical,
          languages: {
            ...Object.fromEntries(locales.map((l) => [hreflangOf(l), `${hubBase}/${localeSegment(l)}/professionals/${hub.slug}`])),
            "x-default": `${hubBase}/${localeSegment(defaultLocale)}/professionals/${hub.slug}`,
          },
        },
        openGraph: { title: copy.metaTitle, description: copy.description, url: hubCanonical, type: "website" },
      }
    }
    return {
      title: { absolute: t("professional_not_found") },
    }
  }

  // Omschrijving uit het werk zelf, niet uit de zelfgeschreven
  // bedrijfstekst. Die beloofde bij elk bedrijf iets anders en vaak
  // iets wat Arco juist niet claimt; deze noemt alleen wat er staat.
  // Heeft een bedrijf nog geen gepubliceerd werk, dan is er niets te
  // noemen en is hun eigen tekst alsnog het beste wat er is.
  const detailFacts = await fetchProDetailFacts(professional.id, locale)
  const description =
    detailFacts.types.length > 0 || detailFacts.cities.length > 0
      ? proDetailDescription(locale, { company: professional.name, ...detailFacts })
      : professional.description ??
        (professional.location
          ? t("discover_in_location", { name: professional.name, location: professional.location })
          : t("discover_name", { name: professional.name }))

  const baseUrl = getSiteUrl()
  // Self-canonicalize per locale (the unprefixed URL redirects; a
  // canonical pointing at a redirect is ignored and both locale
  // variants index independently). x-default = default-locale URL.
  const canonical = `${baseUrl}/${localeSegment(locale)}/professionals/${slug}`
  const xDefault = `${baseUrl}/${localeSegment(defaultLocale)}/professionals/${slug}`
  const languages = Object.fromEntries(
    locales.map((l) => [hreflangOf(l), `${baseUrl}/${localeSegment(l)}/professionals/${slug}`])
  )

  // {naam} — {hoofddienst} in {plaats}. De kale bedrijfsnaam verspilde
  // het slot waar we het best staan: positie 8,5 met 0,51% CTR, waar op
  // die positie 2 à 3% hoort. Een naam die de zoeker net zelf heeft
  // ingetypt voegt niets toe; de dienst en de plaats wel.
  const titleSuffix = professional.primaryService
    ? professional.city
      ? `${professional.primaryService} in ${professional.city}`
      : professional.primaryService
    : professional.city
      ? `in ${professional.city}`
      : null
  const pageTitle = titleSuffix ? `${professional.name} — ${titleSuffix}` : professional.name

  // Een bureau uit een land dat nog niet live is: niet in Google tot we het
  // gemaild hebben (lib/countries.ts). De deeplink blijft werken.
  const { data: countryRow } = await supabase.from("companies").select("country").eq("slug", slug).maybeSingle()
  const hiddenFromSearch = !isLiveCountryName((countryRow as { country?: string | null } | null)?.country)

  return {
    title: { absolute: pageTitle },
    description,
    ...(hiddenFromSearch ? { robots: { index: false, follow: false } } : {}),
    alternates: {
      canonical,
      languages: { ...languages, "x-default": xDefault },
    },
    openGraph: {
      title: pageTitle,
      description,
      url: canonical,
      // og:image is provided by opengraph-image.tsx co-located with this
      // route — omit `images` here so Next.js doesn't emit two <meta
      // property="og:image"> tags.
    },
  }
}

export default async function ProfessionalDetailPage({ params }: { params: Promise<PageParams> }) {
  const { slug: requestedSlug, locale } = await params
  // Required for next-intl on a page with `revalidate` set — without
  // this, getTranslations() in nested server components falls back to
  // the default locale (nl) and the page renders mixed languages.
  setRequestLocale(locale)
  const t = await getTranslations("professional_detail")

  // Resolve through company_redirects. If the company has been renamed,
  // 308-redirect to the new canonical URL so Google passes link equity and
  // existing share links keep working. Cheap one-row lookup against an
  // indexed `old_slug` column — runs before any expensive fetches.
  const supabase = await createServerSupabaseClient()
  const slug = await resolveCompanyRedirect(requestedSlug, supabase)
  if (slug !== requestedSlug) {
    permanentRedirect(`/${localeSegment(locale)}/professionals/${slug}`)
  }

  // Photographer detection — swaps in the photographer-specific specs
  // bar (Established / Specialismen / Talen / Samenwerkingen) and the
  // "Gefotografeerde projecten" heading further down. Cheap one-column
  // lookup against the just-resolved slug.
  const audienceRow = await supabase
    .from("companies")
    .select("id, audience, specialties")
    .eq("slug", slug)
    .maybeSingle()
  const isPhotographer = audienceRow.data?.audience === "pro"
  const photographerSpecialties = Array.isArray(audienceRow.data?.specialties)
    ? (audienceRow.data!.specialties as string[]).filter((v): v is string => typeof v === "string" && v.length > 0)
    : []

  // Distinct project owners this photographer has been credited beside.
  // Mirrors fetchPhotographerDetail's collaborationsCount so the specs
  // bar matches "Samenwerkingen 1" on the edit page.
  let photographerCollaborationsCount = 0
  if (isPhotographer && audienceRow.data?.id) {
    const { data: myLinks } = await supabase
      .from("project_professionals")
      .select("project_id")
      .eq("company_id", audienceRow.data.id)
      .in("status", ["listed", "live_on_page"])
    const myProjectIds = Array.from(
      new Set((myLinks ?? []).map((r) => r.project_id).filter((v): v is string => typeof v === "string")),
    )
    if (myProjectIds.length > 0) {
      const { data: ownerRows } = await supabase
        .from("project_professionals")
        .select("company_id, project_id, is_project_owner, projects!inner(status)")
        .in("project_id", myProjectIds)
        .eq("is_project_owner", true)
        .eq("projects.status", "published")
      photographerCollaborationsCount = new Set(
        (ownerRows ?? [])
          .map((r) => r.company_id)
          .filter((v): v is string => typeof v === "string"),
      ).size
    }
  }

  // First try normal fetch (listed companies)
  let professional = await fetchProfessionalDetail(slug, { locale })


  // If not found, check if current user is an owner/member and allow preview
  if (!professional) {
    const { data: { user } } = await supabase.auth.getUser()

    if (user) {
      // Check if user is an admin
      const { data: profile } = await supabase
        .from("profiles")
        .select("admin_role, user_types")
        .eq("id", user.id)
        .maybeSingle()

      if (profile && isAdminUser(profile.user_types, profile.admin_role)) {
        professional = await fetchProfessionalDetail(slug, { allowUnlisted: true, locale })
      }

      // Check if user owns or is a member of this company
      if (!professional) {
        const { createServiceRoleSupabaseClient } = await import("@/lib/supabase/server")
        const serviceClient = createServiceRoleSupabaseClient()
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug)
        const companyQuery = isUuid
          ? serviceClient.from("companies").select("id, owner_id").eq("id", slug).maybeSingle()
          : serviceClient.from("companies").select("id, owner_id").eq("slug", slug).maybeSingle()
        const { data: company } = await companyQuery

        if (company) {
          const isOwner = company.owner_id === user.id
          let isMember = false
          if (!isOwner) {
            // Team membership: read from company_contacts (joined to persons
            // to match the auth user). Keep the legacy professionals fallback
            // until that table is dropped too.
            const [contactResult, professionalResult] = await Promise.all([
              serviceClient
                .from("company_contacts")
                .select("id, person:persons!inner(auth_user_id)")
                .eq("company_id", company.id)
                .eq("person.auth_user_id", user.id)
                .in("role", ["owner", "admin", "member"])
                .maybeSingle(),
              serviceClient.from("professionals").select("id").eq("company_id", company.id).eq("user_id", user.id).maybeSingle(),
            ])
            isMember = !!contactResult.data || !!professionalResult.data
          }

          if (isOwner || isMember) {
            professional = await fetchProfessionalDetail(slug, { allowUnlisted: true, locale })
          }
        }
      }
    }
  }

  // Merken en vestigingen zijn admin-only zolang de merkenlaag niet
  // publiek is: de secties renderen alleen voor een admin-kijker.
  let viewerIsAdmin = false
  {
    const { data: { user: viewer } } = await supabase.auth.getUser()
    if (viewer) {
      const { data: viewerProfile } = await supabase.from("profiles").select("admin_role, user_types").eq("id", viewer.id).maybeSingle()
      viewerIsAdmin = Boolean(viewerProfile && isAdminUser(viewerProfile.user_types, viewerProfile.admin_role))
    }
  }

  if (!professional) {
    // Hub fallback — see generateMetadata.
    const hub = await resolveProfessionalHub(slug)
    if (hub) {
      const allHubs = await getProfessionalHubs()
      // Plain async function call — sidesteps a TS2786 false positive on
      // async-component JSX (same pattern as the project hub routes).
      return await ProfessionalHubPage({ hub, allHubs, locale })
    }
    notFound()
  }

  // Company icon (logo or initials)
  const companyIcon = professional.company.logoUrl ?? null
  const companyInitials = getInitials(professional.name)

  // Services for badge
  const servicesBadge = professional.services.length > 0
    ? professional.services.slice(0, 2).join(' · ')
    : t("professional_services_fallback")

  // Specs
  const specs = {
    location: professional.company.city ? `${professional.company.city}, NL` : professional.location,
    established: professional.company.foundedYear ?? null,
    teamSize: professional.company.teamSizeMin ?? null,
    languages: professional.company.languages ?? [],
    certificates: professional.company.certificates ?? [],
  }

  // Contact info
  const contact = {
    officeAddress: professional.company.address,
    websiteUrl: professional.company.domain ? `https://${professional.company.domain}` : null,
  }

  return (
    <div className="min-h-screen bg-white">
      <CompanyStructuredData professional={professional} />
      <TrackProfessionalView companyId={professional.company.id} slug={slug} />
      <Header />


      <ProfessionalSubNav
        companyId={professional.company.id}
        name={professional.name}
        imageUrl={
          // Same cover chain as the discover card: company cover photo,
          // else first project photo, else logo — so both share popups
          // present the company identically.
          professional.gallery.find((g) => g.isCover)?.url
          ?? professional.gallery[0]?.url
          ?? professional.projects[0]?.image
          ?? professional.company.logoUrl
          ?? null
        }
        slug={slug}
        profession={servicesBadge}
        location={specs.location ?? undefined}
        hasProjects={professional.projects.length > 0}
        // Merken en showrooms staan (nog) alleen voor admins op de pagina.
        hasBrands={viewerIsAdmin && professional.brands.length > 0}
        showroomCount={viewerIsAdmin ? professional.locations.length : 0}
        contact={{
          logoUrl: companyIcon,
          initials: companyInitials,
          subtitle: [servicesBadge, professional.company.city].filter(Boolean).join(" · ") || null,
        }}
      />

      <div id="details" className="wrap" style={{ marginTop: '120px', marginBottom: '60px' }}>
        <ProfessionalHeader
          name={professional.name}
          services={servicesBadge}
          allServices={professional.services}
          description={professional.description}
          companyIcon={companyIcon}
          companyInitials={companyInitials}
          primaryServiceSlug={(professional.company as { primaryServiceSlug?: string | null }).primaryServiceSlug ?? null}
        />

        {isPhotographer ? (
          <PhotographerSpecs
            location={specs.location}
            address={contact.officeAddress ?? null}
            city={professional.company.city ?? null}
            name={professional.name}
            placeId={professional.company.googlePlaceId ?? null}
            foundedYear={specs.established}
            specialties={photographerSpecialties}
            collaborationsCount={photographerCollaborationsCount}
            domain={professional.company.domain ?? null}
          />
        ) : (
          <ProfessionalSpecs
            location={specs.location}
            address={contact.officeAddress ?? null}
            city={professional.company.city ?? null}
            name={professional.name}
            placeId={professional.company.googlePlaceId ?? null}
            established={specs.established}
            teamSize={specs.teamSize}
            certificates={specs.certificates}
            domain={professional.company.domain ?? null}
          />
        )}
      </div>

      {/* Only show projects section if there are projects */}
      {professional.projects.length > 0 && (
        <ProfessionalProjects
          projects={professional.projects}
          heading={isPhotographer ? t("photographed_projects") : undefined}
        />
      )}

      {viewerIsAdmin && (
        <>
          <ProfessionalBrands brands={professional.brands} categories={professional.brandCategories} />
          <ProfessionalLocations locations={professional.locations} fallbackLogoUrl={companyIcon} />
        </>
      )}

      <Footer />
    </div>
  )
}

// Helper function to get initials
function getInitials(name: string): string {
  const words = name.split(' ')
  if (words.length >= 2) {
    return words[0][0] + words[1][0]
  }
  return words[0].substring(0, 2)
}
