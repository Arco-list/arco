"use client"
import { useCallback, useEffect, useState } from "react"

import { useLocale } from "next-intl"
import { getBrowserSupabaseClient } from "@/lib/supabase/browser"
import { getLocalizedName } from "@/lib/locale-name"
import type { Tables } from "@/lib/supabase/types"

const CACHE_TTL_MS = 5 * 60 * 1000

let taxonomyCache: {
  categories: CategoryRow[]
  taxonomyOptions: TaxonomyMap
  cities: string[]
  fetchedAt: number
  locale: string
  sector: string
} | null = null

let inFlightPromise: Promise<void> | null = null
let inFlightSector: string | null = null

// Alleen de dimensie die nog gevuld wordt. Zie migratie 283: de andere
// vier hebben nul selecties over 186 projecten en verdwijnen uit het
// enum, en een .in() met een verdwenen label geeft een queryfout.
const TAXONOMY_TYPES: Tables<"project_taxonomy_options">["taxonomy_type"][] = [
  "project_style",
]

type CategoryRow = Tables<"categories"> & {
  project_category_attributes?: Pick<Tables<"project_category_attributes">, "is_listable"> | null
}

type TaxonomyOptionRow = Tables<"project_taxonomy_options">

type TaxonomyMap = Partial<Record<TaxonomyOptionRow["taxonomy_type"], TaxonomyOptionRow[]>>

interface ProjectTaxonomyState {
  categories: CategoryRow[]
  taxonomyOptions: TaxonomyMap
  cities: string[]
  isLoading: boolean
  error: string | null
  refresh: () => Promise<void>
}

/** `sector`: wonen (standaard) of Arco Public — welke projecttypes het filter kent. */
export function useProjectTaxonomy(sector: "residential" | "public" = "residential"): ProjectTaxonomyState {
  const locale = useLocale()
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [taxonomyOptions, setTaxonomyOptions] = useState<TaxonomyMap>({})
  const [cities, setCities] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const applyCache = (cache: typeof taxonomyCache) => {
    if (!cache) return
    setCategories(cache.categories)
    setTaxonomyOptions(cache.taxonomyOptions)
    setCities(cache.cities)
  }

  const loadTaxonomy = useCallback(async (options: { force?: boolean } = {}) => {
    const { force = false } = options
    setIsLoading(true)
    setError(null)

    try {
      const now = Date.now()
      if (!force && taxonomyCache && taxonomyCache.locale === locale && taxonomyCache.sector === sector && now - taxonomyCache.fetchedAt < CACHE_TTL_MS) {
        applyCache(taxonomyCache)
        return
      }

      if (!force && inFlightPromise && inFlightSector === sector) {
        await inFlightPromise
        applyCache(taxonomyCache)
        return
      }

      const supabase = getBrowserSupabaseClient()

      const run = async () => {
        const [categoriesResult, taxonomyResult, citiesResult] = await Promise.all([
          supabase
            .from("categories")
            .select(
              "id,name,name_nl,slug,parent_id,sort_order,category_type,project_category_attributes(is_listable)",
            )
            .eq("is_active", true)
            // De types van de sector: wonen (Villa, …) of public (Hotel,
            // Kantoor; migratie 383). "both" hoort bij allebei.
            .in("sector" as never, [sector, "both"])
            .order("sort_order", { ascending: true, nullsFirst: false })
            .order("name", { ascending: true }),
          supabase
            .from("project_taxonomy_options")
            .select(
              "id,name,name_nl,slug,taxonomy_type,sort_order,icon,is_active",
            )
            .eq("is_active", true)
            .in("taxonomy_type", TAXONOMY_TYPES)
            .order("taxonomy_type", { ascending: true })
            .order("sort_order", { ascending: true, nullsFirst: false })
            .order("name", { ascending: true }),
          supabase.rpc("get_project_cities"),
        ])

        if (categoriesResult.error) {
          throw categoriesResult.error
        }
        if (taxonomyResult.error) {
          throw taxonomyResult.error
        }
        if (citiesResult.error) {
          throw citiesResult.error
        }

        const nextCategories = ((categoriesResult.data as CategoryRow[]) ?? []).map((c) => ({
          ...c,
          name: getLocalizedName(c as any, locale),
        }))

        const grouped: TaxonomyMap = {}
        for (const option of ((taxonomyResult.data as TaxonomyOptionRow[]) ?? []).map((o) => ({
          ...o,
          name: getLocalizedName(o as any, locale),
        }))) {
          if (!grouped[option.taxonomy_type]) {
            grouped[option.taxonomy_type] = []
          }
          grouped[option.taxonomy_type]!.push(option)
        }

        const nextCities = (citiesResult.data as Array<{ city: string }> | null)
          ?.map((row) => row.city)
          .filter((city): city is string => Boolean(city)) ?? []

        taxonomyCache = {
          categories: nextCategories,
          taxonomyOptions: grouped,
          cities: nextCities,
          fetchedAt: Date.now(),
          locale,
          sector,
        }

        applyCache(taxonomyCache)
      }

      const promise = run()
      inFlightPromise = promise
      inFlightSector = sector
      await promise
      inFlightPromise = null
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to load taxonomy data"
      setError(message)
    } finally {
      setIsLoading(false)
    }
  }, [sector])

  useEffect(() => {
    void loadTaxonomy()
  }, [loadTaxonomy])

  return {
    categories,
    taxonomyOptions,
    cities,
    isLoading,
    error,
    refresh: async () => {
      taxonomyCache = null
      await loadTaxonomy({ force: true })
    },
  }
}
