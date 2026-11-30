"use client"

import { COUNTRY_NAME_BY_CODE } from "@/lib/countries"
import { useCallback, useEffect, useRef, useState } from "react"
import { useLocale } from "next-intl"

import { getBrowserSupabaseClient } from "@/lib/supabase/browser"
import type { ProfessionalCard } from "@/lib/professionals/types"
import { orderCardsForFeaturedFeed } from "@/lib/professionals/sort"
import { useProfessionalFilters } from "@/contexts/professional-filter-context"

/** Regions expand to their member cities for querying — a selected city
 * INSIDE a selected region refines it (the region then contributes
 * nothing beyond the chosen city); disjoint selections union. Mirrors
 * the projects location semantics. */
const effectiveCityFilters = (
  selectedCities: string[],
  selectedRegions: string[],
  regionCityMap: Record<string, string[]>,
): string[] =>
  Array.from(new Set([
    ...selectedCities,
    ...selectedRegions.flatMap((r) => {
      const members = regionCityMap[r] ?? []
      return members.some((m) => selectedCities.includes(m)) ? [] : members
    }),
  ]))

import { translateProfessionalService } from "@/lib/project-translations"

const PLACEHOLDER_IMAGE = "/placeholder.svg?height=300&width=300"
// First page leaves a slot for the inline map card so the grid shows
// exactly 5 full rows on desktop (14 pros + 1 map card = 15 = 5×3).
// Subsequent pages add full rows (multiples of 3) so the alignment is
// preserved as the user loads more.
// 29 (not 30): the first grid page reserves one slot, mirroring the
// old 14-vs-15 split. MUST match INITIAL_PAGE_SIZE in
// lib/professionals/queries.ts (the SSR fetch).
const FIRST_PAGE_SIZE = 29
const PAGE_SIZE = 15
// Hard cap on markers pulled for the full-screen map. At current scale
// (tens of pros) this is never hit; kept as a guardrail so a runaway
// query never streams megabytes to the client. When we approach this
// cap in real usage, switch to a coords-only projection.
export const MAP_MAX_MARKERS = 500

type SearchProfessionalsRow = {
  id: string
  user_id: string | null
  first_name: string | null
  last_name: string | null
  company_id: string | null
  company_name: string | null
  company_slug: string | null
  company_logo: string | null
  company_domain: string | null
  company_city: string | null
  company_state_region: string | null
  company_country: string | null
  company_latitude: number | null
  company_longitude: number | null
  primary_specialty: string | null
  primary_specialty_slug: string | null
  primary_service_name: string | null
  services_offered: string[] | null
  is_verified: boolean | null
  cover_photo_url: string | null
  specialty_ids: string[] | null
  specialty_parent_ids: string[] | null
  credited_sum?: number
  views_count?: number
  is_featured?: boolean
}

interface UseProfessionalsQueryResult {
  professionals: ProfessionalCard[]
  /** All professionals ever fetched (unfiltered) — used for instant client-side map filtering */
  allProfessionals: ProfessionalCard[]
  total: number
  isLoading: boolean
  isLoadingMore: boolean
  error: string | null
  hasMore: boolean
  /** Resolves true when a page was actually fetched, false when the
   *  call was a no-op (already loading, or nothing left). */
  loadMore: () => Promise<boolean>
  refetch: () => Promise<void>
}

const mapRowToCard = (row: SearchProfessionalsRow, locale: string = "en"): ProfessionalCard | null => {
  const companyId = row.company_id
  if (!companyId && !row.company_name) {
    return null
  }

  const fullName = [row.first_name, row.last_name].filter(Boolean).join(" ").trim()
  const name = row.company_name || fullName || "Professional"

  // Primary service comes back from the RPC as the English display name;
  // translate via PROFESSIONAL_SERVICE_LABELS so NL visitors see a Dutch
  // label without a DB round-trip.
  const profession =
    translateProfessionalService(row.primary_service_name, locale)
    ?? row.primary_service_name
    ?? "Professional services"

  // Use company location (city, country)
  const locationParts = [row.company_city, row.company_country].filter((value): value is string => Boolean(value))
  const location = locationParts.length > 0 ? locationParts.join(", ") : "Location unavailable"

  const specialties = Array.isArray(row.services_offered)
    ? row.services_offered
        .filter((value): value is string => Boolean(value))
        .map((value) => translateProfessionalService(value, locale) ?? value)
    : []

  return {
    id: companyId,
    slug: row.company_slug || companyId,
    companyId: companyId,
    professionalId: row.id,
    name,
    profession,
    primaryServiceSlug: row.primary_specialty_slug ?? null,
    location,
    image: row.cover_photo_url || row.company_logo || PLACEHOLDER_IMAGE,
    logoUrl: row.company_logo ?? null,
    specialties,
    isVerified: Boolean(row.is_verified),
    isFeatured: Boolean(row.is_featured),
    domain: row.company_domain ?? null,
    latitude: row.company_latitude ?? null,
    longitude: row.company_longitude ?? null,
    specialtyIds: Array.isArray(row.specialty_ids) ? row.specialty_ids : [],
    specialtyParentIds: Array.isArray(row.specialty_parent_ids) ? row.specialty_parent_ids : [],
    city: row.company_city ? row.company_city.toLowerCase().trim() : null,
  }
}

export function useProfessionalsQuery(
  initialProfessionals: ProfessionalCard[] = [],
  initialTotal?: number,
): UseProfessionalsQueryResult {
  const locale = useLocale()
  const {
    selectedCategories,
    selectedServices,
    selectedCities,
    selectedRegions,
    regionCityMap,
    selectedCountry,
    keyword,
    taxonomy,
    sortBy,
  } = useProfessionalFilters()

  const [professionals, setProfessionals] = useState<ProfessionalCard[]>(initialProfessionals)
  const [allProfessionals, setAllProfessionals] = useState<ProfessionalCard[]>(initialProfessionals)
  const [hasMore, setHasMore] = useState(initialProfessionals.length === FIRST_PAGE_SIZE)
  const [currentOffset, setCurrentOffset] = useState(initialProfessionals.length)
  // Seeded from SSR — `fetchDiscoverProfessionals` returns the real total so
  // the result count is correct on first paint. Falls back to the loaded
  // length only if the caller didn't pass a total.
  const [total, setTotal] = useState(initialTotal ?? initialProfessionals.length)
  const [isLoading, setIsLoading] = useState(false) // Start with SSR data
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const abortControllerRef = useRef<AbortController | null>(null)
  const hasInitialDataRef = useRef(initialProfessionals.length > 0)
  // Capture the sort the SSR data was fetched with so we know to refetch if
  // the user changes the sort before triggering any other filter.
  const initialSortRef = useRef(sortBy)
  // Featured-feed rotation seed: fresh per mount (every reload reorders),
  // stable across "Load more" (pagination never repeats or drops a company).
  const [shuffleSeed] = useState(() => Math.random())
  // When the SSR page is kept as page 0 of the featured feed, its company
  // ids are excluded from this client's own shuffled sequence (the server
  // shuffled with a different seed) so later pages never repeat them.
  const ssrShownIdsRef = useRef<string[] | null>(null)

  const fetchPage = useCallback(
    async (offset: number, replace: boolean) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }

      const controller = new AbortController()
      abortControllerRef.current = controller

      if (replace) {
        setIsLoading(true)
      } else {
        setIsLoadingMore(true)
      }
      setError(null)

      try {
        const supabase = getBrowserSupabaseClient()

        // Validate that filters are UUIDs, not slugs
        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        const isUuid = (value: string) => UUID_REGEX.test(value)

        const validCategories = selectedCategories.filter(isUuid)
        const validServices = selectedServices.filter(isUuid)

        // ── NIET ONGEFILTERD WEGVRAGEN ────────────────────────────────
        //
        // Een filterwaarde is een slug tot de taxonomie geladen is en
        // hem naar een id heeft vertaald. Niet-UUID's werden hier
        // weggegooid, en een leeg service_filters betekent voor de RPC
        // "geen filter" — dus stond er op /professionals/lighting-
        // designer "135 professionals" boven een pagina die er zes
        // hoort te tonen. Een filter die niet uit te drukken is moet
        // DICHTslaan, niet open: liever even de vorige uitslag laten
        // staan dan de hele database tonen alsof dat het antwoord is.
        //
        // De hydratatie lost de tokens alsnog op en draait deze fetch
        // dan opnieuw, dus dit is uitstel en geen afstel.
        const unresolvedFilters =
          (selectedCategories.length > 0 && validCategories.length === 0) ||
          (selectedServices.length > 0 && validServices.length === 0)
        if (unresolvedFilters) {
          if (replace) setIsLoading(false)
          else setIsLoadingMore(false)
          if (abortControllerRef.current === controller) abortControllerRef.current = null
          return
        }

        const filterParams = {
          search_query: keyword.trim().length > 0 ? keyword.trim() : null,
          // Het land uit de breadcrumb (migratie 391); alle landen = geen filter.
          country_filter: selectedCountry === "ALL" ? null : COUNTRY_NAME_BY_CODE[selectedCountry] ?? "Netherlands",
          state_filter: null,
          city_filters: (() => { const c = effectiveCityFilters(selectedCities, selectedRegions, regionCityMap); return c.length > 0 ? c : null })(),
          category_filters: validCategories.length > 0 ? validCategories : null,
          service_filters: validServices.length > 0 ? validServices : null,
          max_hourly_rate: null,
          verified_only: false,
        }

        const size = offset === 0 ? FIRST_PAGE_SIZE : PAGE_SIZE
        // Featured (default) sort is a seeded rotation computed client-side:
        // fetch the whole matching set once, order with this mount's seed,
        // slice the page locally. Other sorts page inside the RPC.
        const featuredFeed = sortBy === "featured"
        const dataPromise = supabase.rpc(
          "search_professionals",
          {
            ...filterParams,
            limit_count: featuredFeed ? 1000 : size,
            offset_count: featuredFeed ? 0 : offset,
            sort_by: sortBy,
          },
          { signal: controller.signal },
        )

        // Fetch total count in parallel on first page
        const countPromise = replace
          ? supabase.rpc("count_professionals", filterParams, { signal: controller.signal })
          : null

        const [{ data, error: rpcError }, countResult] = await Promise.all([
          dataPromise,
          countPromise ?? Promise.resolve(null),
        ])

        if (rpcError) {
          throw rpcError
        }

        if (replace && countResult && !countResult.error && countResult.data != null) {
          setTotal(Number(countResult.data))
        }

        const rows = Array.isArray(data) ? (data as SearchProfessionalsRow[]) : []
        let mapped = rows
          .map((row) => mapRowToCard(row, locale))
          .filter((card): card is ProfessionalCard => card !== null)

        // Accumulate all unique professionals for client-side map filtering.
        // In featured mode `mapped` is the FULL set at this point, which
        // conveniently completes the map in one go.
        setAllProfessionals((prev) => {
          const existing = new Map(prev.map((p) => [p.companyId, p]))
          mapped.forEach((p) => existing.set(p.companyId, p))
          return Array.from(existing.values())
        })

        if (featuredFeed) {
          const ordered = orderCardsForFeaturedFeed(mapped, shuffleSeed)
          const excluded = new Set(ssrShownIdsRef.current ?? [])
          const pool = excluded.size > 0 ? ordered.filter((c) => !excluded.has(c.companyId)) : ordered
          // `offset` counts everything shown so far including the SSR page,
          // which is not part of this client's pool.
          const start = Math.max(0, offset - excluded.size)
          mapped = pool.slice(start, start + size)
        }

        setProfessionals((prev) => (replace ? mapped : [...prev, ...mapped]))
        setHasMore(mapped.length === size)
        setCurrentOffset(offset + mapped.length)
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return
        }
        const message = err instanceof Error ? err.message : "Unable to load professionals"
        setError(message)
        if (replace) {
          setProfessionals([])
          setHasMore(false)
          setCurrentOffset(0)
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
        if (replace) {
          setIsLoading(false)
        } else {
          setIsLoadingMore(false)
        }
      }
    },
    [keyword, selectedCategories, selectedCities, selectedRegions, regionCityMap, selectedServices, sortBy, shuffleSeed, locale, selectedCountry],
  )

  useEffect(() => {
    // Don't fetch until taxonomy is loaded
    if (taxonomy.isLoading) {
      return
    }

    // Check if we have any active filters
    const hasFilters =
      selectedCategories.length > 0 ||
      selectedServices.length > 0 ||
      selectedCities.length > 0 ||
      selectedRegions.length > 0 ||
      // De SSR-pagina is Nederland; een ander land haalt zijn eigen lijst op.
      selectedCountry !== "NL" ||
      keyword.trim().length > 0

    // If we have initial SSR data, no filters, and the sort hasn't changed
    // from the one the SSR fetch used, the initial data is still valid.
    // The flag is deliberately NOT consumed here — this effect re-runs on
    // dependency identity churn without anything user-visible changing, and
    // consuming it made the second run refetch, visibly reshuffling the
    // seeded featured feed right after SSR paint.
    if (hasInitialDataRef.current && !hasFilters && sortBy === initialSortRef.current) {
      if (sortBy === "featured") {
        ssrShownIdsRef.current = initialProfessionals
          .map((p) => p.companyId)
          .filter((id): id is string => Boolean(id))
      }
      return
    }

    // A real filter/sort change: the SSR page is stale from here on and any
    // fetch renders the full client sequence, so nothing is excluded.
    hasInitialDataRef.current = false
    ssrShownIdsRef.current = null

    // Don't clear professionals — keep old data visible until new results arrive
    setHasMore(true)
    setCurrentOffset(0)
    void fetchPage(0, true)
  }, [fetchPage, taxonomy.isLoading, selectedCategories.length, selectedServices.length, selectedCities, selectedRegions, keyword, sortBy])

  /** Resolves true when this call actually fetched a page. Callers that
   *  ration auto-loading must count STARTS, not attempts — see the
   *  observer in professionals-grid.tsx. */
  const loadMore = useCallback(async (): Promise<boolean> => {
    if (isLoading || isLoadingMore || !hasMore) {
      return false
    }
    await fetchPage(currentOffset, false)
    return true
  }, [fetchPage, currentOffset, hasMore, isLoading, isLoadingMore])

  const refetch = useCallback(async () => {
    setCurrentOffset(0)
    await fetchPage(0, true)
  }, [fetchPage])

  return {
    professionals,
    allProfessionals,
    total,
    isLoading,
    isLoadingMore,
    error,
    hasMore,
    loadMore,
    refetch,
  }
}

// ─── Full-set fetch for the map view ────────────────────────────────
//
// The list uses paginated `search_professionals`; the map needs the
// whole matching result set in one shot. Runs only while `enabled` is
// true (i.e. the map overlay is open) and refetches whenever the
// filters change so the markers stay in sync.
//
// Currently returns the full ProfessionalCard row shape — see
// MAP_MAX_MARKERS above and the note in professionals-grid.tsx for
// when to switch to a coords-only projection.
export function useProfessionalsForMap(enabled: boolean): {
  mapProfessionals: ProfessionalCard[]
  isMapLoading: boolean
} {
  const locale = useLocale()
  const {
    selectedCategories,
    selectedServices,
    selectedCities,
    selectedRegions,
    regionCityMap,
    selectedCountry,
    keyword,
    sortBy,
  } = useProfessionalFilters()

  const [mapProfessionals, setMapProfessionals] = useState<ProfessionalCard[]>([])
  const [isMapLoading, setIsMapLoading] = useState(false)

  useEffect(() => {
    if (!enabled) return

    const controller = new AbortController()
    setIsMapLoading(true)

    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const isUuid = (v: string) => UUID_REGEX.test(v)
    const validCategories = selectedCategories.filter(isUuid)
    const validServices = selectedServices.filter(isUuid)

    const filterParams = {
      search_query: keyword.trim().length > 0 ? keyword.trim() : null,
      country_filter: selectedCountry === "ALL" ? null : COUNTRY_NAME_BY_CODE[selectedCountry] ?? "Netherlands",
      state_filter: null,
      city_filters: (() => { const c = effectiveCityFilters(selectedCities, selectedRegions, regionCityMap); return c.length > 0 ? c : null })(),
      category_filters: validCategories.length > 0 ? validCategories : null,
      service_filters: validServices.length > 0 ? validServices : null,
      max_hourly_rate: null,
      verified_only: false,
    }

    const supabase = getBrowserSupabaseClient()
    ;(async () => {
      try {
        const { data, error: rpcError } = await supabase.rpc(
          "search_professionals",
          { ...filterParams, limit_count: MAP_MAX_MARKERS, offset_count: 0, sort_by: sortBy },
          { signal: controller.signal },
        )
        if (controller.signal.aborted) return
        if (rpcError) {
          setMapProfessionals([])
          return
        }
        const rows = Array.isArray(data) ? (data as SearchProfessionalsRow[]) : []
        const mapped = rows
          .map((row) => mapRowToCard(row, locale))
          .filter((card): card is ProfessionalCard => card !== null)

        if (mapped.length >= MAP_MAX_MARKERS) {
          // Structural signal — first time this triggers in real usage,
          // move the map to a coords-only projection.
          console.warn(`[map] hit MAP_MAX_MARKERS (${MAP_MAX_MARKERS}); consider a coords-only projection`)
        }
        setMapProfessionals(mapped)
      } catch {
        if (controller.signal.aborted) return
        setMapProfessionals([])
      } finally {
        if (!controller.signal.aborted) setIsMapLoading(false)
      }
    })()

    return () => controller.abort()
    // selectedRegions/regionCityMap feed effectiveCityFilters above —
    // without them in the deps a province filter never refetched the map.
  }, [enabled, keyword, selectedCategories, selectedServices, selectedCities, selectedRegions, regionCityMap, sortBy, locale, selectedCountry])

  return { mapProfessionals, isMapLoading }
}
