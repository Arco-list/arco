"use client"

import { useCallback, useEffect, useState } from "react"
import type { SupabaseClient } from "@supabase/supabase-js"

import {
  FALLBACK_BUDGET_OPTIONS,
  FALLBACK_BUILDING_TYPE_OPTIONS,
  FALLBACK_CATEGORY_OPTIONS,
  FALLBACK_PROJECT_STYLE_OPTIONS,
  FALLBACK_PROJECT_TYPES,
  FALLBACK_SIZE_OPTIONS,
  type ProjectDetailsDropdownOption,
  sortByOrderThenLabel,
} from "@/lib/project-details"
import type { Tables } from "@/lib/supabase/types"

type CategoryWithAttributes = Tables<"categories">

type ProjectTaxonomyOption = Tables<"project_taxonomy_options">

export type ProjectTaxonomyState = {
  categoryOptions: ProjectDetailsDropdownOption[]
  projectTypeOptionsByCategory: Record<string, ProjectDetailsDropdownOption[]>
  isLoadingTaxonomy: boolean
  taxonomyError: string | null
  projectTaxonomyError: string | null
  projectStyleOptions: ProjectDetailsDropdownOption[]
  buildingTypeOptions: ProjectDetailsDropdownOption[]
  sizeOptions: ProjectDetailsDropdownOption[]
  budgetOptions: ProjectDetailsDropdownOption[]
  reload: () => Promise<void>
}

const DEFAULT_TAXONOMY_STATE: ProjectTaxonomyState = {
  categoryOptions: [],
  projectTypeOptionsByCategory: {},
  isLoadingTaxonomy: true,
  taxonomyError: null,
  projectTaxonomyError: null,
  projectStyleOptions: [...FALLBACK_PROJECT_STYLE_OPTIONS],
  buildingTypeOptions: [...FALLBACK_BUILDING_TYPE_OPTIONS],
  sizeOptions: [...FALLBACK_SIZE_OPTIONS],
  budgetOptions: [...FALLBACK_BUDGET_OPTIONS],
  reload: async () => {},
}

export const useProjectTaxonomyOptions = (supabase: SupabaseClient, sector: "residential" | "public" = "residential") => {
  const [taxonomyState, setTaxonomyState] = useState<ProjectTaxonomyState>(DEFAULT_TAXONOMY_STATE)

  const applyFallbackTaxonomy = useCallback(() => {
    const sortedCategories = [...FALLBACK_CATEGORY_OPTIONS].sort(sortByOrderThenLabel)
    const fallbackTypes: Record<string, ProjectDetailsDropdownOption[]> = {}

    Object.entries(FALLBACK_PROJECT_TYPES).forEach(([key, options]) => {
      fallbackTypes[key] = [...options].sort(sortByOrderThenLabel)
    })

    setTaxonomyState((prev) => ({
      ...prev,
      categoryOptions: sortedCategories,
      projectTypeOptionsByCategory: fallbackTypes,
    }))
  }, [])

  const applyFallbackProjectTaxonomy = useCallback(() => {
    setTaxonomyState((prev) => ({
      ...prev,
      projectStyleOptions: [...FALLBACK_PROJECT_STYLE_OPTIONS].sort(sortByOrderThenLabel),
      buildingTypeOptions: [...FALLBACK_BUILDING_TYPE_OPTIONS].sort(sortByOrderThenLabel),
      sizeOptions: [...FALLBACK_SIZE_OPTIONS].sort(sortByOrderThenLabel),
      budgetOptions: [...FALLBACK_BUDGET_OPTIONS].sort(sortByOrderThenLabel),
    }))
  }, [])

  const loadTaxonomy = useCallback(
    async (isMounted: () => boolean) => {
      setTaxonomyState((prev) => ({
        ...prev,
        isLoadingTaxonomy: true,
        taxonomyError: null,
      }))

      const { data, error } = await supabase
        .from("categories")
        .select("id,name,slug,sort_order,parent_id,is_listing_type")
        .eq("is_active", true)
        // De types van de sector van het project: wonen of arco public (migratie 383).
        .in("sector" as never, sector === "public" ? ["public", "both"] : ["residential", "both"])
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("name", { ascending: true })

      if (!isMounted()) {
        return
      }

      if (error) {
        applyFallbackTaxonomy()
        setTaxonomyState((prev) => ({
          ...prev,
          isLoadingTaxonomy: false,
          taxonomyError: error.message,
        }))
        return
      }

      const records = (data ?? []) as CategoryWithAttributes[]
      if (records.length === 0) {
        applyFallbackTaxonomy()
        setTaxonomyState((prev) => ({
          ...prev,
          isLoadingTaxonomy: false,
        }))
        return
      }

      // Build project type list from active categories.
      // Parent categories that have children are service categories (Design & Planning, Construction, etc.)
      // Parent categories without children are project types (Villa, Apartment, Penthouse, etc.)
      const allParents = records.filter((r) => !r.parent_id)
      const allChildren = records.filter((r) => r.parent_id)

      // Identify which parents have children (service categories)
      const parentsWithChildren = new Set(allChildren.map((c) => c.parent_id!))

      // Project types = parent categories without children
      const projectTypeParents = allParents.filter((r) => !parentsWithChildren.has(r.id))

      const listingTypes: ProjectDetailsDropdownOption[] = []
      const groupedProjectTypes: Record<string, ProjectDetailsDropdownOption[]> = {}

      for (const parent of projectTypeParents) {
        listingTypes.push({
          value: parent.id,
          label: parent.name,
          sortOrder: parent.sort_order ?? 0,
        })
      }

      if (listingTypes.length === 0) {
        applyFallbackTaxonomy()
        setTaxonomyState((prev) => ({
          ...prev,
          isLoadingTaxonomy: false,
        }))
        return
      }

      listingTypes.sort(sortByOrderThenLabel)

      setTaxonomyState((prev) => ({
        ...prev,
        categoryOptions: listingTypes,
        projectTypeOptionsByCategory: groupedProjectTypes,
        isLoadingTaxonomy: false,
      }))
    },
    [applyFallbackTaxonomy, supabase, sector],
  )

  const loadProjectTaxonomy = useCallback(
    async (isMounted: () => boolean) => {
      const { data, error } = await supabase
        .from("project_taxonomy_options")
        .select("id, taxonomy_type, name, slug, sort_order, icon")
        // Alleen project_style wordt hier nog gebruikt. De andere drie
        // werden opgehaald en meteen weggegooid: building_type droeg
        // scope-waarden die niet matchen met projects.building_type, en
        // size_range en budget_tier hebben in 186 projecten nul
        // selecties. Migratie 283 verwijdert die laatste twee, en een
        // .in() met een verdwenen enumlabel is geen lege uitkomst maar
        // een queryfout — vandaar dat dit vóór die migratie uit moet.
        .in("taxonomy_type", ["project_style"])
        .eq("is_active", true)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("name", { ascending: true })

      if (!isMounted()) {
        return
      }

      if (error || !data) {
        applyFallbackProjectTaxonomy()
        setTaxonomyState((prev) => ({
          ...prev,
          projectTaxonomyError: error?.message ?? prev.projectTaxonomyError,
        }))
        return
      }

      // Partial, en zonder vooraf gevulde sleutels: zo blijft dit staan
      // als het enum krimpt (283) of groeit, in plaats van te breken op
      // een sleutel die niet meer bestaat.
      // De rij die hier terugkomt is de smalle select, niet de volle
      // ProjectTaxonomyOption — vandaar dat de waarde het type van data
      // zelf draagt in plaats van de tabelrij.
      const grouped: Partial<Record<ProjectTaxonomyOption["taxonomy_type"], typeof data>> = {}
      for (const option of data) {
        const key = option.taxonomy_type as ProjectTaxonomyOption["taxonomy_type"]
        if (!grouped[key]) {
          grouped[key] = []
        }
        grouped[key]!.push(option)
      }

      const styles = (grouped.project_style ?? [])
        .map<ProjectDetailsDropdownOption>((option) => ({
          value: option.id,
          label: option.name,
          sortOrder: option.sort_order,
        }))
        .sort(sortByOrderThenLabel)

      // The project_taxonomy_options.building_type rows in DB are
      // scope-shaped (new-build / renovated / interior-designed) — leftover
      // mislabel that doesn't match what projects.building_type stores
      // ("villa", "house", "apartment", …). Skip the DB lookup here and
      // fall through to FALLBACK_BUILDING_TYPE_OPTIONS, which mirrors
      // PROJECT_BUILDING_TYPES from lib/project-translations.ts.
      const buildingTypes: ProjectDetailsDropdownOption[] = []

      // Zelfde verhaal als building_type hierboven: size_range en
      // budget_tier stonden wel in de DB maar zijn in 186 projecten nooit
      // geselecteerd, dus deze twee afleidingen leverden altijd al een
      // lege lijst op en de dropdowns kwamen hoe dan ook uit
      // FALLBACK_SIZE_OPTIONS en FALLBACK_BUDGET_OPTIONS. Migratie 283
      // haalt de rijen en de enumwaarden weg.
      const sizes: ProjectDetailsDropdownOption[] = []
      const budgets: ProjectDetailsDropdownOption[] = []

      setTaxonomyState((prev) => ({
        ...prev,
        projectStyleOptions: styles.length ? styles : [...FALLBACK_PROJECT_STYLE_OPTIONS].sort(sortByOrderThenLabel),
        buildingTypeOptions: buildingTypes.length
          ? buildingTypes
          : [...FALLBACK_BUILDING_TYPE_OPTIONS].sort(sortByOrderThenLabel),
        sizeOptions: sizes.length ? sizes : [...FALLBACK_SIZE_OPTIONS].sort(sortByOrderThenLabel),
        budgetOptions: budgets.length ? budgets : [...FALLBACK_BUDGET_OPTIONS].sort(sortByOrderThenLabel),
        projectTaxonomyError: null,
      }))
    },
    [applyFallbackProjectTaxonomy, supabase],
  )

  const loadAll = useCallback(async () => {
    let mounted = true
    const isMounted = () => mounted

    await Promise.all([loadTaxonomy(isMounted), loadProjectTaxonomy(isMounted)])

    return () => {
      mounted = false
    }
  }, [loadProjectTaxonomy, loadTaxonomy])

  useEffect(() => {
    let mounted = true
    const isMounted = () => mounted

    void loadTaxonomy(isMounted)
    void loadProjectTaxonomy(isMounted)

    return () => {
      mounted = false
    }
  }, [loadProjectTaxonomy, loadTaxonomy])

  const reload = useCallback(async () => {
    const cleanup = await loadAll()
    cleanup()
  }, [loadAll])

  return {
    ...taxonomyState,
    reload,
  }
}
