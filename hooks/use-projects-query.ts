"use client"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useLocale } from "next-intl"
import { canonicalizeScope, getProjectTranslation, translateScope } from "@/lib/project-translations"

import { getBrowserSupabaseClient } from "@/lib/supabase/browser"
import type { Tables } from "@/lib/supabase/types"
import { PROJECT_TYPE_FILTERS, isAllowedProjectSubType, isAllowedProjectType } from "@/lib/project-type-filter-map"
import { applyProjectSort, DEFAULT_PROJECT_SORT, type ProjectSort } from "@/lib/projects/sort"
import { regionSpellings } from "@/lib/provinces"
import { orderFeaturedFeed } from "@/lib/projects/featured-shuffle"

import { useFilters } from "@/contexts/filter-context"

const buildTypeTokenSet = (categories: Tables<"categories">[]): Set<string> => {
  const tokens = new Set<string>()

  const register = (value?: string | null) => {
    if (!value) return
    tokens.add(value)
    tokens.add(value.toLowerCase())
  }

  categories.forEach((category) => {
    register(category.id)
    register(category.slug)
    register(category.name)
  })

  return tokens
}

const escapeIlikePattern = (value: string) =>
  value
    .normalize("NFC")
    .replace(/\\/g, "\\\\")
    .replace(/[%_]/g, "\\$&")
    .replace(/'/g, "''")

/**
 * Geeft null terug als GEEN van de geselecteerde typen op te lossen is.
 *
 * Stond hier `return query` — de ongefilterde vraag. Een typefilter dat
 * nog niet vertaald is (de waarden zijn slugs tot de taxonomie binnen
 * is) verdween daarmee stilletjes, en de pagina toonde alles alsof dat
 * het antwoord was. Hetzelfde patroon stond aan de professionals-kant
 * en liet /professionals/lighting-designer "135 professionals" voeren
 * waar er zes horen te staan.
 *
 * Een filter dat niet uit te drukken is hoort DICHT te slaan. De
 * aanroeper slaat de fetch dan over; de hydratatie lost de tokens
 * alsnog op en draait hem opnieuw.
 */
const applyTypeFilters = (query: any, selectedTypes: string[], categoriesById: Map<string, any>) => {
  // Resolve category UUIDs to slugs for matching against primary_category_slug
  const slugs = selectedTypes
    .map((id) => categoriesById.get(id)?.slug)
    .filter(Boolean) as string[]
  if (slugs.length === 0) return selectedTypes.length > 0 ? null : query
  return query.in("primary_category_slug", slugs)
}

interface UseProjectsQueryOptions {
  pageSize?: number
  initialProjects?: ProjectSummaryRow[]
  sort?: ProjectSort
}

// 30 on the first load — 15 read as five thin rows you scrolled past
// in two swipes. MUST match INITIAL_PAGE_SIZE in lib/projects/queries.ts
// (the SSR fetch): the hasMore init and the SSR total-correction both
// key on this equality.
const DEFAULT_PAGE_SIZE = 30
const MAX_PAGE_SIZE = 100
type CategoryRow = Tables<"categories"> & {
  project_category_attributes?: Pick<Tables<"project_category_attributes">, "is_listable"> | null
}

type ProjectSummaryRow = Tables<"project_search_documents">

interface PaginatedProjects {
  data: ProjectSummaryRow[]
  total: number
}

interface UseProjectsQueryResult {
  projects: ProjectSummaryRow[]
  total: number
  isLoading: boolean
  error: string | null
  hasMore: boolean
  /** Resolves true when a page was actually fetched, false when the
   *  call was a no-op (already loading, or nothing left). */
  loadMore: () => Promise<boolean>
  refetch: () => Promise<void>
  typePhotoOverrides: Record<string, { url: string; alt?: string | null }>
  spacePhotoOverrides: Record<string, { url: string; alt?: string | null }>
}

export function useProjectsQuery({
  pageSize = DEFAULT_PAGE_SIZE,
  initialProjects = [],
  sort = DEFAULT_PROJECT_SORT,
}: UseProjectsQueryOptions = {}): UseProjectsQueryResult {
  const {
    selectedTypes,
    selectedStyles,
    selectedLocations,
    selectedRegions,
    selectedCountry,
    visibleCountries,
    regionCityMap,
    selectedSpace,
    selectedFeatures,
    selectedBuildingTypes,
    selectedScopes,
    selectedBuildingFeatures,
    selectedSizes,
    selectedBudgets,
    projectYearRange,
    buildingYearRange,
    taxonomy,
    keyword,
    sector,
  } = useFilters()
  // Wonen leest project_search_documents, Arco Public de public tegenhanger
  // (migratie 389) — dezelfde kolommen.
  const docsView = (sector === "public" ? "project_public_documents" : "project_search_documents") as "project_search_documents"

  const locale = useLocale()

  const [projects, setProjects] = useState<ProjectSummaryRow[]>(initialProjects)
  const [total, setTotal] = useState(initialProjects.length)
  const [page, setPage] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(initialProjects.length === DEFAULT_PAGE_SIZE)
  const [typePhotoOverrides, setTypePhotoOverrides] = useState<Record<string, { url: string; alt?: string | null }>>({})
  const [spacePhotoOverrides, setSpacePhotoOverrides] = useState<Record<string, { url: string; alt?: string | null }>>({})

  const hasInitialDataRef = useRef(initialProjects.length > 0)
  // Capture the sort the SSR data was fetched with so we know to refetch
  // if the user changes the sort before triggering any other filter.
  const initialSortRef = useRef<ProjectSort>(sort)
  // Seed for the featured feed's scope-rotation shuffle: fresh per mount
  // (so every reload reorders), stable across "Load more" (so pagination
  // never duplicates or drops projects within a visit).
  const [shuffleSeed] = useState(() => Math.random())
  // When the SSR page is kept as page 0 of the featured feed, its ids are
  // excluded from this client's own shuffled sequence (the server shuffled
  // with a different seed) so later pages never repeat them.
  const ssrShownIdsRef = useRef<string[] | null>(null)
  // One-shot: the background count query that fixes `total` after SSR.
  const ssrTotalCorrectedRef = useRef(false)

  const categories = taxonomy.categories as CategoryRow[]

  const validTypeTokens = useMemo(() => buildTypeTokenSet(categories), [categories])

  const categoriesById = useMemo(() => {
    const map = new Map<string, CategoryRow>()
    categories.forEach((category) => {
      if (category.id) {
        map.set(category.id, category)
      }
    })
    return map
  }, [categories])

  const childCategoriesByParent = useMemo(() => {
    const map = new Map<string, CategoryRow[]>()
    categories.forEach((category) => {
      if (!category.parent_id) return
      const list = map.get(category.parent_id) ?? []
      list.push(category)
      map.set(category.parent_id, list)
    })
    map.forEach((list) => {
      list.sort((a, b) => {
        const orderDiff = (a.sort_order ?? Number.MAX_SAFE_INTEGER) - (b.sort_order ?? Number.MAX_SAFE_INTEGER)
        if (orderDiff !== 0) return orderDiff
        return (a.name ?? "").localeCompare(b.name ?? "")
      })
    })
    return map
  }, [categories])

  const normalizedTypes = useMemo(() => {
    if (categories.length === 0 || validTypeTokens.size === 0) {
      return selectedTypes
    }
    return selectedTypes.filter((type) => {
      if (!type) return false
      return validTypeTokens.has(type) || validTypeTokens.has(type.toLowerCase())
    })
  }, [selectedTypes, categories, validTypeTokens])

  const typeFilterValues = useMemo(() => {
    if (normalizedTypes.length === 0) return []
    const resolved = new Set<string>()

    normalizedTypes.forEach((typeId) => {
      if (!typeId) return
      const category = categoriesById.get(typeId)
      if (!category) return

      if (category.parent_id) {
        resolved.add(category.id)
        return
      }

      const children = childCategoriesByParent.get(category.id) ?? []
      children
        .filter((child) => child.id)
        .forEach((child) => {
          resolved.add(child.id as string)
        })

      resolved.add(category.id)
    })

    return Array.from(resolved)
  }, [categoriesById, childCategoriesByParent, normalizedTypes])

  const filters = useMemo(
    () => ({
      types: typeFilterValues,
      styles: selectedStyles,
      // Regions expand to their member cities for querying — the region
      // itself is one chip in the UI, many city terms in the query. A
      // selected city INSIDE a selected region refines it (drill-down):
      // the region then contributes nothing beyond the chosen city.
      // Cities outside any selected region still add as a union.
      locations: Array.from(new Set([
        ...selectedLocations,
        ...selectedRegions.flatMap((r) => {
          const members = regionCityMap[r] ?? []
          return members.some((m) => selectedLocations.includes(m)) ? [] : members
        }),
      ])),
      // Regions ALSO match address_region directly — some projects carry a
      // region but no city (privacy-vague locations), so the member-city
      // expansion alone misses them. Drill-down rule mirrors `locations`:
      // a selected city inside the region supersedes the region term.
      regions: selectedRegions.filter((r) => {
        const members = regionCityMap[r] ?? []
        return !members.some((m) => selectedLocations.includes(m))
      }),
      // Land (migratie 385): standaard NL, "ALL" = geen landfilter.
      country: selectedCountry,
      // "Alle landen" = de landen die deze bezoeker kan kiezen, niet ook
      // de landen die nog niet live zijn.
      countries: visibleCountries.map((c) => c.code),
      features: selectedFeatures,
      buildingTypes: selectedBuildingTypes,
      scopes: selectedScopes,
      buildingFeatures: selectedBuildingFeatures,
      projectYearRange,
      buildingYearRange,
      keyword: keyword.trim(),
    }),
    [
      typeFilterValues,
      selectedStyles,
      selectedLocations,
      selectedRegions,
      selectedCountry,
      visibleCountries,
      regionCityMap,
      selectedFeatures,
      selectedBuildingTypes,
      selectedScopes,
      selectedBuildingFeatures,
      projectYearRange,
      buildingYearRange,
      keyword,
    ],
  )

  const imageCategorySearchOrder = useMemo(() => {
    const order: string[] = []
    const seen = new Set<string>()

    normalizedTypes.forEach((typeId) => {
      if (!typeId) return
      const category = categoriesById.get(typeId)
      if (!category) return

      if (category.parent_id) {
        if (!seen.has(category.id)) {
          order.push(category.id)
          seen.add(category.id)
        }
        return
      }

      let preferredChild: CategoryRow | undefined

      if (isAllowedProjectType(category.name ?? "")) {
        const allowedNames = PROJECT_TYPE_FILTERS[category.name as keyof typeof PROJECT_TYPE_FILTERS]
        for (const name of allowedNames) {
          if (name === category.name) continue
          const candidates = childCategoriesByParent.get(category.id) ?? []
          const match = candidates.find((child) => child.name === name)
          if (match) {
            preferredChild = match
            break
          }
        }
      }

      if (!preferredChild) {
        const candidates = (childCategoriesByParent.get(category.id) ?? []).filter(
          (child) => child.project_category_attributes?.is_listable,
        )
        preferredChild = candidates[0]
      }

      if (preferredChild && preferredChild.id && !seen.has(preferredChild.id)) {
        order.push(preferredChild.id)
        seen.add(preferredChild.id)
      }

      if (category.id && !seen.has(category.id)) {
        order.push(category.id)
        seen.add(category.id)
      }
    })

    // Add building features to the search order for cover image override
    selectedBuildingFeatures.forEach((featureId) => {
      if (featureId && !seen.has(featureId)) {
        order.push(featureId)
        seen.add(featureId)
      }
    })

    return order
  }, [categoriesById, childCategoriesByParent, normalizedTypes, selectedBuildingFeatures])

  const effectivePageSize = useMemo(() => Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE), [pageSize])

  const fetchProjects = useCallback(
    async (pageIndex: number): Promise<PaginatedProjects> => {
      const supabase = getBrowserSupabaseClient()
      const from = pageIndex * effectivePageSize
      const to = from + effectivePageSize - 1

      // Applies every active discover filter to `query`. Returns null when
      // a filter proves the result set empty (space with no photos).
      // NB: the builder is wrapped in an object because Supabase query
      // builders are thenables — returning one bare from an async function
      // would make `await` EXECUTE the query instead of returning it.
      const applyFilters = async (query: any): Promise<{ query: any } | null> => {
      // Space filter: find project IDs that have photos tagged with the selected space
      if (selectedSpace) {
        const { data: spaceRows } = await supabase
          .from("spaces")
          .select("id")
          .eq("slug", selectedSpace)
          .limit(1)

        const spaceId = spaceRows?.[0]?.id
        if (spaceId) {
          // Only include projects that have photos assigned to features in this space
          const { data: featureRows } = await supabase
            .from("project_features")
            .select("project_id, project_photos!project_photos_feature_id_fkey(id)")
            .eq("space_id", spaceId)

          // Plus de deelprojecten die deze ruimte ZIJN (primary_space_id):
          // een tuinhuis hoeft geen foto onder "Tuinhuis" te hebben om
          // een tuinhuis te zijn. De kaart valt dan terug op de omslag.
          const { data: partialRows } = await supabase
            .from(docsView)
            .select("id")
            .eq("kind", "partial")
            .eq("primary_space_id", spaceId)

          const projectIds = [...new Set([
            ...(featureRows ?? [])
              .filter((f) => f.project_id && Array.isArray(f.project_photos) && f.project_photos.length > 0)
              .map((f) => f.project_id as string),
            ...((partialRows ?? []) as Array<{ id: string | null }>).map((r) => r.id).filter((id): id is string => Boolean(id)),
          ])]
          if (projectIds.length > 0) {
            query = query.in("id", projectIds)
          } else {
            // No projects have photos in this space — empty result set
            return null
          }
        }
      }

      // Deelprojecten (een keuken, een zwembad) horen bij een ruimte, niet
      // in de hoofdgrid tussen de villa's: alleen zichtbaar zodra een
      // ruimtefilter actief is. Zie migratie 297 (projects.kind).
      if (!selectedSpace) {
        query = query.neq("kind", "partial")
      }

      if (filters.types.length > 0) {
        const typed = applyTypeFilters(query, filters.types, categoriesById)
        // null = het typefilter staat aan maar is nog niet op te lossen.
        // Niet ongefilterd wegvragen; de volgende pass doet het wel.
        if (typed === null) return null
        query = typed
      }

      if (filters.country !== "ALL") {
        query = query.eq("country_code", filters.country)
      } else if (filters.countries.length > 0) {
        query = query.in("country_code", filters.countries)
      }

      if (filters.styles.length > 0) {
        query = query.contains("style_preferences", filters.styles)
      }

      if (filters.locations.length > 0 || filters.regions.length > 0) {
        // Union of: free-text location match (legacy labels like
        // "Walcheren"), exact address_city match, and — for region
        // selections — exact address_region match, which is the only way
        // to reach projects that have a region but no city.
        const quote = (v: string) => `"${v.replace(/"/g, '')}"`
        const terms = [
          ...filters.locations.map((loc) => `location.ilike.%${escapeIlikePattern(loc)}%`),
          ...(filters.locations.length > 0
            ? [`address_city.in.(${filters.locations.map(quote).join(",")})`]
            : []),
          ...(filters.regions.length > 0
            ? [`address_region.in.(${filters.regions.flatMap(regionSpellings).map(quote).join(",")})`]
            : []),
        ]
        query = query.or(terms.join(","))
      }

      if (filters.features.length > 0) {
        query = query.contains("features", filters.features)
      }
      if (filters.keyword) {
        const pattern = `%${escapeIlikePattern(filters.keyword)}%`
        query = query.or(
          [
            `title.ilike.${pattern}`,
            `location.ilike.${pattern}`,
            `description.ilike.${pattern}`,
            `primary_category.ilike.${pattern}`,
            `building_type.ilike.${pattern}`,
            `project_type.ilike.${pattern}`,
          ].join(",")
        )
      }

      if (filters.buildingTypes.length > 0) {
        query = query.in("building_type", filters.buildingTypes)
      }

      // Scope filter — slugs (new_build / renovation / interior_design)
      // map back to the English display strings that projects.project_type
      // currently stores. canonicalizeScope tolerates any variant if the
      // URL ever carries an unexpected value.
      if (filters.scopes.length > 0) {
        const displayValues = filters.scopes
          .map((slug) => {
            const canon = canonicalizeScope(slug)
            return canon ? translateScope(canon, "en") : null
          })
          .filter((v): v is string => v !== null)
        if (displayValues.length > 0) {
          query = query.in("project_type", displayValues)
        }
      }

      if (filters.projectYearRange[0] !== null) {
        query = query.gte("project_year", filters.projectYearRange[0] as number)
      }
      if (filters.projectYearRange[1] !== null) {
        query = query.lte("project_year", filters.projectYearRange[1] as number)
      }
      if (filters.buildingYearRange[0] !== null) {
        query = query.gte("building_year", filters.buildingYearRange[0] as number)
      }
      if (filters.buildingYearRange[1] !== null) {
        query = query.lte("building_year", filters.buildingYearRange[1] as number)
      }

      return { query }
      }

      let data: ProjectSummaryRow[]
      let count: number

      if (sort === "featured") {
        // Seeded scope-rotation feed (lib/projects/featured-shuffle.ts):
        // fetch the matching ids once, order them locally with this
        // mount's seed, then page by id list. The seed is stable for the
        // visit, so "Load more" continues one consistent sequence — and a
        // reload reshuffles.
        const idFiltered = await applyFilters(
          supabase.from(docsView).select("id, is_featured, project_type"),
        )
        if (!idFiltered) return { data: [], total: 0 }
        const { data: idRows, error: idError } = await idFiltered.query.limit(1000)
        if (idError) throw idError

        let orderedIds = orderFeaturedFeed(idRows ?? [], shuffleSeed)
        let sliceFrom = from
        const ssrShownIds = ssrShownIdsRef.current
        if (ssrShownIds && ssrShownIds.length > 0) {
          // The grid already shows the SSR page (ordered by the server's
          // own seed). Exclude those and treat this fetch as continuing
          // after them: page 1 starts at the top of the remainder.
          const skip = new Set(ssrShownIds)
          orderedIds = orderedIds.filter((id) => !skip.has(id))
          sliceFrom = Math.max(0, (pageIndex - 1) * effectivePageSize)
          count = ssrShownIds.length + orderedIds.length
        } else {
          count = orderedIds.length
        }

        const pageIds = orderedIds.slice(sliceFrom, sliceFrom + effectivePageSize)
        if (pageIds.length === 0) {
          data = []
        } else {
          const { data: pageRows, error: pageError } = await supabase
            .from(docsView)
            .select("*")
            .in("id", pageIds)
          if (pageError) throw pageError
          const orderIndex = new Map(pageIds.map((id, i) => [id, i]))
          data = ((pageRows ?? []) as ProjectSummaryRow[])
            .slice()
            .sort((a, b) => (orderIndex.get(a.id ?? "") ?? 0) - (orderIndex.get(b.id ?? "") ?? 0))
        }
      } else {
        let query: any = supabase
          .from(docsView)
          .select("*", { count: "exact" })
        query = applyProjectSort(query, sort)
        query = query.range(from, to)
        const filtered = await applyFilters(query)
        if (!filtered) return { data: [], total: 0 }

        const { data: queryData, error: supabaseError, count: queryCount } = await filtered.query
        if (supabaseError) {
          throw supabaseError
        }
        data = (queryData ?? []) as ProjectSummaryRow[]
        count = queryCount ?? 0
      }

      // Fetch preview photos for card carousel (max 5 per project)
      const projectIds = (data ?? []).map((p: ProjectSummaryRow) => p.id).filter(Boolean) as string[]
      if (projectIds.length > 0) {
        const { data: photos } = await supabase
          .from("project_photos")
          .select("id, project_id, url, alt_text, order_index, is_primary, feature_id")
          .in("project_id", projectIds)
          .order("is_primary", { ascending: false, nullsFirst: false })
          .order("order_index", { ascending: true, nullsFirst: false })

        if (photos) {
          const photosByProject = new Map<string, typeof photos>()
          for (const photo of photos) {
            if (!photo.project_id) continue
            const existing = photosByProject.get(photo.project_id) ?? []
            if (existing.length < 5) existing.push(photo)
            photosByProject.set(photo.project_id, existing)
          }

          for (const project of (data ?? []) as any[]) {
            const projectPhotos = photosByProject.get(project.id) ?? []
            project.photos = projectPhotos.map((p: any) => ({
              id: p.id,
              url: p.url,
              alt: p.alt_text ?? null,
              space: null,
              order_index: p.order_index ?? 0,
              is_primary: p.is_primary ?? false,
            }))
          }
        }
      }

      // Owning studio per project — mirrors the SSR discover query so
      // client-fetched pages (Load more, filtered views) show the same
      // professional line as the SSR cards instead of dropping it.
      if (projectIds.length > 0) {
        const { data: ownerRows } = await supabase
          .from("project_professionals")
          .select("project_id, company:companies!company_id(name, slug, status)")
          .in("project_id", projectIds)
          .eq("is_project_owner", true)
          .in("status", ["live_on_page", "listed"])
        const ownerByProject = new Map<string, { name: string; slug: string | null }>()
        for (const row of (ownerRows ?? []) as any[]) {
          if (!row.project_id || !row.company || row.company.status === "unclaimed") continue
          if (!ownerByProject.has(row.project_id)) {
            ownerByProject.set(row.project_id, { name: row.company.name, slug: row.company.slug ?? null })
          }
        }
        for (const project of (data ?? []) as any[]) {
          const owner = ownerByProject.get(project.id) ?? null
          project.professional_name = owner?.name ?? null
          project.professional_slug = owner?.slug ?? null
        }
      }

      // Resolve locale-aware title/description from projects.translations.
      // Falls back to the base column when no translation exists.
      const localized = (data ?? []).map((row: ProjectSummaryRow) => ({
        ...row,
        title: getProjectTranslation(
          { title: row.title, translations: (row as { translations?: Record<string, any> | null }).translations ?? null },
          "title",
          locale,
        ) || row.title,
        description: getProjectTranslation(
          { description: row.description, translations: (row as { translations?: Record<string, any> | null }).translations ?? null },
          "description",
          locale,
        ) || row.description,
      }))

      return {
        data: localized,
        total: count ?? 0,
      }
    },
    [effectivePageSize, filters, selectedSpace, locale, sort, shuffleSeed, docsView],
  )

  const fetchTypePhotoOverrides = useCallback(
    async (projectRows: ProjectSummaryRow[]) => {
      if (imageCategorySearchOrder.length === 0 || projectRows.length === 0) {
        return {}
      }

      const projectIds = projectRows
        .map((project) => project.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)

      if (projectIds.length === 0) {
        return {}
      }

      const supabase = getBrowserSupabaseClient()

      const { data: featureRows, error: featureError } = await supabase
        .from("project_features")
        .select("project_id, category_id, cover_photo_id")
        .in("project_id", Array.from(new Set(projectIds)))
        .in("category_id", Array.from(new Set(imageCategorySearchOrder)))
        .order("order_index", { ascending: true })

      if (featureError) {
        throw featureError
      }

      const validFeatures =
        featureRows?.filter(
          (feature) =>
            feature.project_id &&
            feature.category_id &&
            feature.cover_photo_id &&
            imageCategorySearchOrder.includes(feature.category_id),
        ) ?? []

      if (validFeatures.length === 0) {
        return {}
      }

      const coverPhotoIds = Array.from(
        new Set(
          validFeatures
            .map((feature) => feature.cover_photo_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      )

      let photoMap = new Map<string, { url: string; alt?: string | null }>()

      if (coverPhotoIds.length > 0) {
        const { data: photos, error: photoError } = await supabase
          .from("project_photos")
          .select("id, url, alt_text")
          .in("id", coverPhotoIds)

        if (photoError) {
          throw photoError
        }

        photoMap = new Map(
          (photos ?? [])
            .filter((photo) => photo.id && photo.url)
            .map((photo) => [photo.id as string, { url: photo.url!, alt: photo.alt_text ?? null }]),
        )
      }

      const featuresByProject = new Map<string, typeof validFeatures>()
      validFeatures.forEach((feature) => {
        const projectId = feature.project_id as string
        const list = featuresByProject.get(projectId) ?? []
        list.push(feature)
        featuresByProject.set(projectId, list)
      })

      const overrides: Record<string, { url: string; alt?: string | null }> = {}

      featuresByProject.forEach((features, projectId) => {
        for (const categoryId of imageCategorySearchOrder) {
          const match = features.find((feature) => feature.category_id === categoryId)
          if (!match) continue
          const coverId = match.cover_photo_id as string | undefined
          if (!coverId) continue
          const photo = photoMap.get(coverId)
          if (photo && photo.url) {
            overrides[projectId] = photo
            break
          }
        }
      })

      return overrides
    },
    [imageCategorySearchOrder],
  )

  const fetchSpacePhotoOverrides = useCallback(
    async (projectRows: ProjectSummaryRow[], spaceSlug: string): Promise<Record<string, { url: string; alt?: string | null }>> => {
      if (!projectRows.length || !spaceSlug) return {}

      const projectIds = projectRows
        .map((p) => p.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)

      if (!projectIds.length) return {}

      const supabase = getBrowserSupabaseClient()

      // Find the space ID for this space slug
      const { data: spaceRows } = await supabase
        .from("spaces")
        .select("id")
        .eq("slug", spaceSlug)
        .limit(1)

      const spaceId = spaceRows?.[0]?.id
      if (!spaceId) return {}

      // Find project features with this space
      const { data: featureRows } = await supabase
        .from("project_features")
        .select("id, project_id, cover_photo_id")
        .in("project_id", projectIds)
        .eq("space_id", spaceId)

      if (!featureRows?.length) return {}

      // 1. Get cover photos for features that have one
      const coverIds = featureRows
        .map((f) => f.cover_photo_id)
        .filter((id): id is string => typeof id === "string")

      let photoMap = new Map<string, { url: string; alt: string | null }>()

      if (coverIds.length > 0) {
        const { data: coverPhotos } = await supabase
          .from("project_photos")
          .select("id, url, alt_text")
          .in("id", coverIds)

        for (const p of coverPhotos ?? []) {
          if (p.id && p.url) photoMap.set(p.id, { url: p.url, alt: p.alt_text ?? null })
        }
      }

      // 2. For features without a cover photo, find any photo assigned to that feature
      const featureIdsWithoutCover = featureRows
        .filter((f) => !f.cover_photo_id)
        .map((f) => f.id)
        .filter(Boolean) as string[]

      let featurePhotoMap = new Map<string, { url: string; alt: string | null }>()

      if (featureIdsWithoutCover.length > 0) {
        const { data: featurePhotos } = await supabase
          .from("project_photos")
          .select("feature_id, url, alt_text")
          .in("feature_id", featureIdsWithoutCover)
          .order("is_primary", { ascending: false })
          .order("order_index", { ascending: true })

        for (const p of featurePhotos ?? []) {
          if (p.feature_id && p.url && !featurePhotoMap.has(p.feature_id)) {
            featurePhotoMap.set(p.feature_id, { url: p.url, alt: p.alt_text ?? null })
          }
        }
      }

      const overrides: Record<string, { url: string; alt?: string | null }> = {}
      featureRows.forEach((f) => {
        if (!f.project_id || overrides[f.project_id]) return
        // Prefer cover photo, fall back to any photo in the feature
        if (f.cover_photo_id && photoMap.has(f.cover_photo_id)) {
          overrides[f.project_id] = photoMap.get(f.cover_photo_id)!
        } else if (f.id && featurePhotoMap.has(f.id)) {
          overrides[f.project_id] = featurePhotoMap.get(f.id)!
        }
      })

      return overrides
    },
    [],
  )

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      // Staat er een typefilter dat nog niet naar een categorie te
      // vertalen is? Dan is de taxonomie nog onderweg. Wachten, niet
      // vragen: de vorige uitslag blijft staan en de volgende pass —
      // zodra de tokens opgelost zijn — haalt het goede antwoord.
      // Zonder dit kiest applyTypeFilters tussen alles tonen en niets
      // tonen, en allebei is een leugen.
      if (filters.types.length > 0 && filters.types.every((id) => !categoriesById.get(id)?.slug)) {
        return
      }
      // Check if we have any active filters
      const hasFilters =
        typeFilterValues.length > 0 ||
        selectedStyles.length > 0 ||
        selectedLocations.length > 0 ||
        // Provinces live in selectedRegions, NOT selectedLocations —
        // without this line a province-only filter counted as "no
        // filters", so the SSR skip-path kept the unfiltered grid and
        // the global total (picking any other filter first masked it).
        selectedRegions.length > 0 ||
        // De serverlijst is Nederland; een ander land is een filter.
        selectedCountry !== "NL" ||
        selectedFeatures.length > 0 ||
        selectedBuildingTypes.length > 0 ||
        selectedScopes.length > 0 ||
        selectedBuildingFeatures.length > 0 ||
        selectedSizes.length > 0 ||
        selectedBudgets.length > 0 ||
        projectYearRange[0] !== null ||
        projectYearRange[1] !== null ||
        buildingYearRange[0] !== null ||
        buildingYearRange[1] !== null ||
        keyword.trim().length > 0 ||
        !!selectedSpace

      // If we have initial SSR data, no filters, and the sort hasn't
      // changed from the one used for SSR, the initial data is still
      // valid — skip the fetch. The flag is deliberately NOT consumed
      // here: this effect re-runs on dependency identity churn (taxonomy
      // loading in, filter-context memo rebuilds) without anything
      // user-visible changing, and consuming the flag on the first run
      // made the second run refetch — visibly reshuffling the seeded
      // featured feed right after SSR paint.
      if (hasInitialDataRef.current && !hasFilters && sort === initialSortRef.current) {
        if (sort === "featured") {
          ssrShownIdsRef.current = initialProjects
            .map((p) => p.id)
            .filter((id): id is string => Boolean(id))
        }
        // SSR only knows its own page, so `total` starts at 15 — fetch
        // the real count in the background without touching the grid.
        // NB: deliberately NOT gated on this effect run's `cancelled`
        // flag — the effect re-runs on taxonomy load moments after
        // mount, and when the count resolved after that cleanup the
        // update was dropped while the one-shot flag blocked retries,
        // leaving the counter stuck at 15 on some loads. The one-shot
        // flag is set on SUCCESS, and the result applies as long as the
        // grid still shows the SSR page (a real filter fetch sets its
        // own total and wins).
        if (!ssrTotalCorrectedRef.current && initialProjects.length === DEFAULT_PAGE_SIZE) {
          void (async () => {
            const supabase = getBrowserSupabaseClient()
            const { count } = await supabase
              .from(docsView)
              .select("id", { count: "exact", head: true })
              .eq("country_code" as never, "NL")
            if (typeof count === "number" && count > 0 && !ssrTotalCorrectedRef.current) {
              ssrTotalCorrectedRef.current = true
              if (hasInitialDataRef.current) {
                setTotal(count)
                setHasMore(count > initialProjects.length)
              }
            }
          })()
        }
        return
      }

      // A real filter/sort change: the SSR page is stale from here on.
      // Any fetch from page 0 renders the full client-shuffled sequence,
      // so nothing is excluded.
      hasInitialDataRef.current = false
      ssrShownIdsRef.current = null

      setIsLoading(true)
      setError(null)
      setProjects([])
      setTypePhotoOverrides({})
      setSpacePhotoOverrides({})
      setPage(0)

      try {
        const result = await fetchProjects(0)
        if (cancelled) return

        // Fetch type and space photo overrides in parallel so they land
        // in the same render as the projects themselves — without this,
        // the grid shows the default cover photo for a frame before
        // swapping to the space-specific image.
        const [typeOverrides, spaceOverrides] = await Promise.all([
          imageCategorySearchOrder.length > 0
            ? fetchTypePhotoOverrides(result.data).catch((e) => {
                console.error("Failed to load type-specific photos", e)
                return {} as Record<string, { url: string; alt?: string | null }>
              })
            : Promise.resolve({} as Record<string, { url: string; alt?: string | null }>),
          selectedSpace
            ? fetchSpacePhotoOverrides(result.data, selectedSpace).catch((e) => {
                console.error("Failed to load space photos", e)
                return {} as Record<string, { url: string; alt?: string | null }>
              })
            : Promise.resolve({} as Record<string, { url: string; alt?: string | null }>),
        ])

        if (cancelled) return

        setProjects(result.data)
        setTypePhotoOverrides(typeOverrides)
        setSpacePhotoOverrides(spaceOverrides)
        setTotal(result.total)
        setHasMore(result.total > result.data.length)
      } catch (err) {
        if (cancelled) return
        const message = err instanceof Error ? err.message : "Failed to load projects"
        setError(message)
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [
    fetchProjects,
    fetchTypePhotoOverrides,
    fetchSpacePhotoOverrides,
    imageCategorySearchOrder,
    // De wacht-op-de-taxonomie-poort hierboven leest deze twee.
    filters,
    categoriesById,
    typeFilterValues.length,
    selectedStyles.length,
    selectedLocations,
    selectedFeatures.length,
    selectedBuildingTypes.length,
    selectedScopes.length,
    selectedBuildingFeatures.length,
    selectedSizes.length,
    selectedBudgets.length,
    projectYearRange,
    buildingYearRange,
    keyword,
    selectedSpace
  ])

  /** Resolves true when this call actually started a fetch. Callers that
   *  ration auto-loading must count STARTS, not attempts: a call that
   *  returns early here costs nothing and must not spend anyone's
   *  budget. */
  const loadMore = useCallback(async (): Promise<boolean> => {
    if (isLoading || !hasMore) return false

    setIsLoading(true)
    setError(null)

    try {
      const nextPage = page + 1
      const result = await fetchProjects(nextPage)

      const [typeOverrides, spaceOverrides] = await Promise.all([
        imageCategorySearchOrder.length > 0
          ? fetchTypePhotoOverrides(result.data).catch((e) => {
              console.error("Failed to load type-specific photos for additional results", e)
              return {} as Record<string, { url: string; alt?: string | null }>
            })
          : Promise.resolve({} as Record<string, { url: string; alt?: string | null }>),
        selectedSpace
          ? fetchSpacePhotoOverrides(result.data, selectedSpace).catch((e) => {
              console.error("Failed to load space photos for additional results", e)
              return {} as Record<string, { url: string; alt?: string | null }>
            })
          : Promise.resolve({} as Record<string, { url: string; alt?: string | null }>),
      ])

      setProjects((prev) => [...prev, ...result.data])
      setTypePhotoOverrides((prev) => ({ ...prev, ...typeOverrides }))
      setSpacePhotoOverrides((prev) => ({ ...prev, ...spaceOverrides }))
      setPage(nextPage)
      setTotal(result.total)
      setHasMore((nextPage + 1) * effectivePageSize < result.total)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load more projects"
      setError(message)
    } finally {
      setIsLoading(false)
    }
    return true
  }, [effectivePageSize, fetchProjects, fetchTypePhotoOverrides, fetchSpacePhotoOverrides, hasMore, imageCategorySearchOrder, isLoading, page, selectedSpace])

  const refetch = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    // Refetch renders from page 0 of the client sequence — nothing excluded.
    ssrShownIdsRef.current = null

    try {
      const result = await fetchProjects(0)

      let overrides: Record<string, { url: string; alt?: string | null }> = {}
      if (imageCategorySearchOrder.length > 0) {
        try {
          overrides = await fetchTypePhotoOverrides(result.data)
        } catch (overrideError) {
          console.error("Failed to load type-specific photos during refetch", overrideError)
        }
      }

      setProjects(result.data)
      setTypePhotoOverrides(overrides)
      setTotal(result.total)
      setPage(0)
      setHasMore(result.total > result.data.length)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to refresh projects"
      setError(message)
    } finally {
      setIsLoading(false)
    }
  }, [fetchProjects, fetchTypePhotoOverrides, imageCategorySearchOrder])

  return {
    projects,
    total,
    isLoading,
    error,
    hasMore,
    loadMore,
    refetch,
    typePhotoOverrides,
    spacePhotoOverrides,
  }
}
