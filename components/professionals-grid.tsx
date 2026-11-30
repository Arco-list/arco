"use client"

import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { Link } from "@/i18n/navigation"
import { ChevronRight } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { QuickRow } from "@/components/quick-row"

import { ProfessionalCard as ProfessionalCardComponent } from "@/components/professional-card"
import { MapPreviewCard, ProfessionalsMap } from "@/components/professionals-map"
import { Footer } from "@/components/footer"
import { useProfessionalFilters, PROFESSIONAL_SORT_OPTIONS } from "@/contexts/professional-filter-context"
import { BreadcrumbSelect, type BreadcrumbSelectItem } from "@/components/project/breadcrumb-select"
import { PROVINCES, cityLabel } from "@/lib/provinces"
import { useSavedProfessionals } from "@/contexts/saved-professionals-context"
import type { ProfessionalCard } from "@/lib/professionals/types"
import { useProfessionalsForMap, useProfessionalsQuery } from "@/hooks/use-professionals-query"
import { SortLinks } from "@/components/sort-links"
import { pluralizeLabel } from "@/lib/pluralize-label"
import { resolveProfessionalServiceIcon } from "@/lib/icons/professional-services"

// Map preview card: positioned via CSS order (3rd on desktop, 2nd on iPad, hidden on mobile)

export function ProfessionalsGrid({
  professionals = [],
  initialTotal,
  hubMode = false,
  preFooter,
  serviceCards = [],
}: {
  professionals?: ProfessionalCard[]
  initialTotal?: number
  /** Hub pages: render the page title as the crawlable h1. */
  hubMode?: boolean
  /** Rendered between the grid and the Footer (this component owns the
   *  Footer) — service hubs pass their editorial prose + FAQ here. */
  preFooter?: React.ReactNode
  /** Service quick-filter cards (the brand-row pattern from product
   *  discover): disc with the service mark, name below. The page passes
   *  only services with enough professionals to be worth a card. */
  serviceCards?: { id: string; slug: string; name: string; nameNl: string | null; label: string }[]
}) {
  const [showMap, setShowMap] = useState(false)
  const t = useTranslations("professionals")
  const gridLocale = useLocale()

  const {
    selectedCategories,
    selectedServices,
    setSelectedServices,
    selectedCities,
    setSelectedCities,
    selectedRegions,
    setSelectedRegions,
    regionCityMap,
    cities,
    keyword,
    taxonomyLabelMap,
    sortBy,
    setSortBy,
    clearAllFilters,
    selectedCountry, setSelectedCountry, visibleCountries, viewerIsAdmin,
  } = useProfessionalFilters()

  const { savedProfessionalIds, saveProfessional, removeProfessional, mutatingProfessionalIds } =
    useSavedProfessionals()

  const {
    professionals: queryProfessionals,
    total,
    isLoading,
    isLoadingMore,
    error,
    refetch,
    hasMore,
    loadMore,
  } = useProfessionalsQuery(professionals, initialTotal)

  // Auto-load: the load-more button doubles as an IntersectionObserver
  // sentinel. Scrolling near it fetches the next page automatically for
  // the first AUTO_LOAD_PAGES pages; after that it becomes a deliberate
  // click again, so the SEO link block and the footer below the grid
  // stay reachable instead of receding forever (the infinite-scroll
  // trap). Manual clicks are never budget-limited.
  const AUTO_LOAD_PAGES = 3
  const autoLoadsRef = useRef(0)
  const loadMoreBtnRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    // A full reload (filter/sort change empties the grid) resets the budget.
    if (isLoading && queryProfessionals.length === 0) autoLoadsRef.current = 0
  }, [isLoading, queryProfessionals.length])

  useEffect(() => {
    const el = loadMoreBtnRef.current
    if (!el || !hasMore) return
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        if (isLoadingMore) return
        if (autoLoadsRef.current >= AUTO_LOAD_PAGES) return
        // Only a page that was actually fetched spends the budget —
        // same reasoning as projects-grid.tsx, where counting attempts
        // burned all three while the first filtered fetch was still in
        // flight and left the grid unable to auto-load ever again.
        void loadMore().then((fetched) => {
          if (fetched) autoLoadsRef.current += 1
        })
      },
      // Start fetching well before the button scrolls into view.
      { rootMargin: "600px 0px" },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, isLoadingMore, loadMore])

  // Sort is applied server-side in the search_professionals RPC so it stays
  // stable across "Load more". The grid just consumes the ordered list.
  const sortedProfessionals = queryProfessionals

  const displayCount = total > sortedProfessionals.length ? total : sortedProfessionals.length

  // ── Filter-driven header (same system as the projects discover) ─────
  const nl = gridLocale === "nl"
  const regionLabel = (r: string) => (PROVINCES[r] ? (nl ? PROVINCES[r].nl : PROVINCES[r].en) : r)
  const derivedRegions = Array.from(
    new Set(
      selectedCities
        .map((c) => Object.keys(regionCityMap).find((r) => (regionCityMap[r] ?? []).includes(c)))
        .filter((r): r is string => Boolean(r)),
    ),
  )
  // Effective provinces = explicit picks plus provinces derived from
  // selected cities — a picked city replaces its region chip, so the
  // derived set keeps the city list narrowed instead of national.
  const crumbEffectiveRegions = Array.from(new Set([...selectedRegions, ...derivedRegions]))
  const cityChoices = (
    crumbEffectiveRegions.length > 0
      ? Array.from(new Set([...crumbEffectiveRegions.flatMap((r) => regionCityMap[r] ?? []), ...selectedCities]))
      : cities
  ).slice().sort((a, b) => a.localeCompare(b))
  const crumbItems = (role: "provinces" | "cities"): BreadcrumbSelectItem[] =>
    role === "provinces"
      ? Object.keys(regionCityMap).map((r) => ({
          label: regionLabel(r),
          checked: selectedRegions.includes(r) || derivedRegions.includes(r),
          onToggle: () => {
            if (selectedRegions.includes(r)) {
              setSelectedRegions(selectedRegions.filter((x) => x !== r))
            } else if (derivedRegions.includes(r)) {
              setSelectedCities(selectedCities.filter((c) => !(regionCityMap[r] ?? []).includes(c)))
            } else {
              setSelectedRegions([...selectedRegions, r])
            }
          },
        }))
      : cityChoices.map((c) => ({
          label: cityLabel(c, gridLocale),
          checked: selectedCities.includes(c),
          onToggle: () => {
            if (selectedCities.includes(c)) {
              setSelectedCities(selectedCities.filter((x) => x !== c))
              return
            }
            // Breadcrumb = drill-down: a city REPLACES the province(s)
            // containing it (the Locatie pill accumulates instead).
            setSelectedCities([...selectedCities, c])
            const remaining = selectedRegions.filter((r) => !(regionCityMap[r] ?? []).includes(c))
            if (remaining.length !== selectedRegions.length) setSelectedRegions(remaining)
          },
        }))
  const showCityLevel = selectedRegions.length > 0 || selectedCities.length > 0

  // ── Land (migratie 391) ─────────────────────────────────────────────
  // Standaard Nederland. Bezoekers kiezen uit de live landen (50+ bedrijven);
  // admins uit elk land met bedrijven, plus "Alle landen".
  const countryName = (code: string) => {
    try { return new Intl.DisplayNames([gridLocale], { type: "region" }).of(code) ?? code } catch { return code }
  }
  const isAllCountries = selectedCountry === "ALL"
  const isNetherlands = selectedCountry === "NL"
  const hasCountryChoice = visibleCountries.length > 1
  const countryItems: BreadcrumbSelectItem[] = [
    ...(viewerIsAdmin ? [{ label: nl ? "Alle landen" : "All countries", checked: isAllCountries, onToggle: () => { if (!isAllCountries) setSelectedCountry("ALL") } }] : []),
    ...visibleCountries.map(({ code }) => ({
      label: countryName(code),
      checked: selectedCountry === code,
      onToggle: () => { if (selectedCountry !== code) setSelectedCountry(code) },
    })),
  ]
  const countryCrumbLabel = isAllCountries ? (nl ? "Alle landen" : "All countries") : countryName(selectedCountry)
  const provinceLabelSource = Array.from(new Set([...selectedRegions, ...derivedRegions]))
  const provinceCrumbLabel =
    provinceLabelSource.length === 0
      ? (nl ? "Kies provincie" : "Choose province")
      : provinceLabelSource.length === 1
        ? regionLabel(provinceLabelSource[0])
        : `${provinceLabelSource.length} ${nl ? "provincies" : "provinces"}`
  const cityCrumbLabel =
    selectedCities.length === 0
      ? (nl ? "Kies plaats" : "Choose city")
      : selectedCities.length === 1
        ? cityLabel(selectedCities[0], gridLocale)
        : `${selectedCities.length} ${nl ? "plaatsen" : "cities"}`

  // Title: "{Types} in {Locations}", capped at two named items per axis.
  // Service GROUPS (categories) read as "{Group} professionals" in the
  // TITLE ("Design & Planning professionals in North Brabant") but stay
  // plain in the breadcrumb leaf.
  const typeIds = [...selectedCategories, ...selectedServices]
  const typesResolved = typeIds.every((id) => taxonomyLabelMap.has(id))
  const plainTypeLabels = typesResolved
    ? [
        ...selectedCategories.map((id) => taxonomyLabelMap.get(id) ?? id),
        ...selectedServices.map((id) => pluralizeLabel(taxonomyLabelMap.get(id) ?? id, 2, gridLocale)),
      ].filter(Boolean)
    : []
  const typeLabels = typesResolved
    ? [
        ...selectedCategories.map((id) => `${taxonomyLabelMap.get(id) ?? id} professionals`),
        ...selectedServices.map((id) => pluralizeLabel(taxonomyLabelMap.get(id) ?? id, 2, gridLocale)),
      ].filter(Boolean)
    : []
  const leafCrumb = plainTypeLabels.length > 0 && plainTypeLabels.length <= 2 ? plainTypeLabels.join(" & ") : null
  const joinAmp = (items: string[]) =>
    items.length === 1 ? items[0] : items.length === 2 ? `${items[0]} & ${items[1]}` : `${items.slice(0, -1).join(", ")} & ${items.at(-1)}`
  const titleRegions = selectedRegions.filter(
    (r) => !(regionCityMap[r] ?? []).some((m) => selectedCities.includes(m)),
  )
  const titleLocations = [...titleRegions.map(regionLabel), ...selectedCities.map((c) => cityLabel(c, gridLocale))]
  const typePart = typeLabels.length === 0 || typeLabels.length > 2 ? t("title") : joinAmp(typeLabels)
  const locationPart =
    titleLocations.length === 0
      ? (isNetherlands ? t("heading_default_location") : isAllCountries ? (nl ? "alle landen" : "all countries") : countryName(selectedCountry))
      : titleLocations.length > 2
        ? `${titleLocations.length} ${nl ? "locaties" : "locations"}`
        : joinAmp(titleLocations)
  const pageTitle = typesResolved ? `${typePart} in ${locationPart}` : t("browse")

  // Zonder keuze en zonder hub is dit de ingang, geen lijst: een eigen
  // kop met één zin eronder; de dienstentegels staan er al.
  const isBrowseHome = !hubMode && isNetherlands && selectedCategories.length === 0 && selectedServices.length === 0 && selectedCities.length === 0 && selectedRegions.length === 0 && !keyword
  // The H1 above describes the filter state; the count line stays minimal.
  const headingText = displayCount === 1 ? "professional" : "professionals"

  // Full result set for the map — the list is paginated, so previously the
  // map only saw whatever was already loaded (14 pros on first paint).
  // This hook fetches the complete filter-matched set when the map opens
  // and refetches whenever filters change while the map is open. Capped at
  // MAP_MAX_MARKERS; see the note in use-professionals-query.ts.
  const { mapProfessionals, isMapLoading } = useProfessionalsForMap(showMap)

  // Check if any professionals have map coordinates
  const hasMappable = sortedProfessionals.some(
    (p) => typeof p.latitude === "number" && typeof p.longitude === "number"
  )

  // When map is shown, replace everything below filter bar with full-width map
  if (showMap) {
    return (
      <ProfessionalsMap
        professionals={mapProfessionals}
        onClose={() => setShowMap(false)}
      />
    )
  }

  return (
    <>
      {/* Page title section — hidden when map is shown */}
      <div className="discover-page-title">
        <div className="wrap">
          <nav aria-label="Breadcrumb" className="discover-breadcrumb">
            {/* Not a link (yet): becomes one again when a dedicated
                professionals landing exists to point at. */}
            <span className="discover-breadcrumb-item">
              {t("title")}
            </span>
            <span className="discover-breadcrumb-sep" aria-hidden="true">/</span>
            {/* Country level: click resets the geo filters to all of
                NL — becomes a country selector once more countries
                exist. */}
            {hasCountryChoice ? (
              <BreadcrumbSelect label={countryCrumbLabel} items={countryItems} muted={false} />
            ) : (
              <button
                type="button"
                className="discover-breadcrumb-item"
                onClick={() => {
                  setSelectedRegions([])
                  setSelectedCities([])
                }}
              >
                {t("breadcrumb_netherlands")}
              </button>
            )}
            {/* Buiten Nederland zijn er geen provincies: direct een plaats. */}
            {!isNetherlands && !isAllCountries && cityChoices.length > 0 && (
              <>
                <span className="discover-breadcrumb-sep" aria-hidden="true">/</span>
                <BreadcrumbSelect label={cityCrumbLabel} items={crumbItems("cities")} muted={selectedCities.length === 0} />
              </>
            )}
            {isNetherlands && (<>
            <span className="discover-breadcrumb-sep" aria-hidden="true">/</span>
            {/* With cities picked the province level collapses from a
                dropdown to a drill-back: one click refilters on the
                covering province(s) and drops the city filters. */}
            {selectedCities.length > 0 ? (
              <button
                type="button"
                className="discover-breadcrumb-item discover-breadcrumb-current"
                onClick={() => {
                  setSelectedRegions(provinceLabelSource)
                  setSelectedCities([])
                }}
              >
                {provinceCrumbLabel}
              </button>
            ) : (
              <BreadcrumbSelect label={provinceCrumbLabel} items={crumbItems("provinces")} muted={provinceLabelSource.length === 0} />
            )}
            {showCityLevel && (
              <>
                <span className="discover-breadcrumb-sep" aria-hidden="true">/</span>
                <BreadcrumbSelect label={cityCrumbLabel} items={crumbItems("cities")} muted={selectedCities.length === 0} />
              </>
            )}
            </>)}
            {leafCrumb && (
              <>
                <span className="discover-breadcrumb-sep" aria-hidden="true">/</span>
                <span className="discover-breadcrumb-item discover-breadcrumb-current">{leafCrumb}</span>
              </>
            )}
          </nav>
          {hubMode ? (
            <h1 className="arco-section-title">{pageTitle}</h1>
          ) : isBrowseHome ? (
            <h1 className="arco-section-title">{t("discover_title")}</h1>
          ) : (
            <h2 className="arco-section-title">{pageTitle}</h2>
          )}
        </div>
      </div>

      {/* Service cards — brand-row pattern from product discover: a disc
          with the hand-drawn service mark, name below. Clicking selects
          that service; the row hides once any service/category filter
          narrows the view (mirroring the brand row). */}
      {serviceCards.length > 0 && selectedServices.length === 0 && selectedCategories.length === 0 && (
        <div className="wrap" style={{ paddingTop: 0, paddingBottom: 40 }}>
          <QuickRow>
            {serviceCards.map((svc) => {
              const ServiceIcon = resolveProfessionalServiceIcon(svc.slug)
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => setSelectedServices([...selectedServices, svc.id])}
                  className="credit-card service-quick-card quick-tile"
                >
                  <div className="credit-icon">
                    <ServiceIcon className="credit-icon-service" strokeWidth={1} />
                  </div>
                  <h3 className="quick-tile-label">{svc.label}</h3>
                </button>
              )
            })}
          </QuickRow>
        </div>
      )}

      <div className="discover-results">
        <div className="wrap">

          {/* Result meta */}
          <div className="discover-results-meta" style={{ justifyContent: "space-between" }}>
            <p className="discover-results-count">
              <strong style={{ fontWeight: 500, color: "var(--arco-black)" }}>
                {(total > sortedProfessionals.length ? total : sortedProfessionals.length).toLocaleString()}
              </strong>{" "}
              {headingText}
            </p>
            <SortLinks options={PROFESSIONAL_SORT_OPTIONS} current={sortBy} onChange={setSortBy} namespace="professionals" />
          </div>

          {/* Error */}
          {error && (
            <div
              style={{
                background: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#dc2626",
                borderRadius: 4,
                padding: "12px 16px",
                marginBottom: 24,
                fontSize: 14,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <span>{error}</span>
              <button
                onClick={refetch}
                style={{
                  fontSize: 13,
                  background: "none",
                  border: "1px solid #fecaca",
                  borderRadius: 4,
                  padding: "4px 10px",
                  cursor: "pointer",
                  color: "#dc2626",
                  flexShrink: 0,
                }}
              >
                {t("retry")}
              </button>
            </div>
          )}

          {/* Grid */}
          <div className="discover-grid">
            {sortedProfessionals.map((professional, index) => {
              const professionalId = professional.id ?? ""
              const isSaved = professionalId ? savedProfessionalIds.has(professionalId) : false
              const isMutating = professionalId ? mutatingProfessionalIds.has(professionalId) : false

              return (
                <Fragment key={`${professional.companyId}-${professional.professionalId}`}>
                  {/* Map card at position 1 — visible only on iPad (2nd card in 2-col row) */}
                  {index === 1 && hasMappable && (
                    <MapPreviewCard
                      className="map-card-tablet"
                      professionals={sortedProfessionals}
                      onClick={() => setShowMap(true)}
                    />
                  )}
                  {/* Map card at position 2 — visible only on desktop (3rd card in 3-col row) */}
                  {index === 2 && hasMappable && (
                    <MapPreviewCard
                      className="map-card-desktop"
                      professionals={sortedProfessionals}
                      onClick={() => setShowMap(true)}
                    />
                  )}
                  <ProfessionalCardComponent
                    professional={professional}
                    isSaved={isSaved}
                    isMutating={isMutating}
                    onToggleSave={(prof) => {
                      if (isSaved) {
                        removeProfessional(professionalId)
                      } else {
                        saveProfessional(prof)
                      }
                    }}
                  />
                </Fragment>
              )
            })}

            {/* Show map card at end if fewer items than positions */}
            {sortedProfessionals.length > 0 && sortedProfessionals.length <= 1 && hasMappable && (
              <MapPreviewCard
                professionals={sortedProfessionals}
                onClick={() => setShowMap(true)}
              />
            )}

            {isLoading && (
              <div
                style={{
                  gridColumn: "1 / -1",
                  display: "flex",
                  justifyContent: "center",
                  padding: "48px 0",
                }}
              >
                <p style={{ fontSize: 14, color: "var(--text-secondary)" }}>{t("loading")}</p>
              </div>
            )}
          </div>

          {!isLoading && sortedProfessionals.length === 0 && !error && (
            <div className="empty-state">
              <h2 className="arco-section-title empty-state__title">{t("no_results")}</h2>
              <p className="arco-body-text empty-state__description">{t("no_results_description")}</p>
              <button type="button" onClick={clearAllFilters} className="btn-primary empty-state__action">
                {t("clear_filters")}
              </button>
            </div>
          )}

          {/* Load more */}
          {hasMore && (
            <div className="discover-load-more">
              <button
                ref={loadMoreBtnRef}
                className="discover-load-more-btn"
                onClick={loadMore}
                disabled={isLoadingMore}
              >
                {isLoadingMore ? t("loading_more") : t("load_more")}
                <ChevronRight size={16} />
              </button>
            </div>
          )}

        </div>
      </div>

      {/* Floating map button */}
      {hasMappable && sortedProfessionals.length > 0 && (
        <button
          className="floating-map-btn"
          onClick={() => setShowMap(true)}
          aria-label={t("show_on_map")}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 1C5.24 1 3 3.13 3 5.75C3 9.5 8 15 8 15C8 15 13 9.5 13 5.75C13 3.13 10.76 1 8 1Z" />
            <circle cx="8" cy="5.75" r="1.75" />
          </svg>
          {t("show_on_map")}
        </button>
      )}

      {preFooter}

      <Footer />
    </>
  )
}
