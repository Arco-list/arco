"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Link } from "@/i18n/navigation"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"

import { translateBuildingType, translateCategoryName } from "@/lib/project-translations"

import { ShareModal } from "@/components/share-modal"
import { AdminFeatureStar } from "@/components/admin-feature-star"

import { useFilters } from "@/contexts/filter-context"
import { cityLabel } from "@/lib/provinces"
import { spaceLabelSingular } from "@/lib/type-labels"
import { useSavedProjects } from "@/contexts/saved-projects-context"
import { useProjectsQuery } from "@/hooks/use-projects-query"
import type { DiscoverProject } from "@/lib/projects/queries"
import { SORT_OPTIONS, type SortOption } from "@/components/filter-bar"
import { SortLinks } from "@/components/sort-links"

interface ProjectsGridProps {
  initialProjects: DiscoverProject[]
  sortBy: SortOption
  onSortChange: (sort: SortOption) => void
}

export function ProjectsGrid({ initialProjects = [], sortBy, onSortChange }: ProjectsGridProps) {
  const t = useTranslations("projects")
  const gridLocale = useLocale()
  const { selectedSpace, taxonomyLabelMap, clearAllFilters } = useFilters()
  const { savedProjectIds, saveProject, removeProject, mutatingProjectIds } = useSavedProjects()
  const { projects, total, isLoading, error, hasMore, loadMore, spacePhotoOverrides } = useProjectsQuery({
    // Must equal the SSR page size (30) — a smaller value here made
    // page 1 refetch rows the SSR page already showed.
    pageSize: 30,
    initialProjects,
    sort: sortBy,
  })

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
    if (isLoading && projects.length === 0) autoLoadsRef.current = 0
  }, [isLoading, projects.length])

  useEffect(() => {
    const el = loadMoreBtnRef.current
    if (!el || !hasMore) return
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        if (isLoading) return
        if (autoLoadsRef.current >= AUTO_LOAD_PAGES) return
        // Spend the budget only on a page that was actually fetched.
        // Counting attempts instead burned it before anything loaded:
        // a hub page empties the grid on mount to run its filtered
        // fetch, the sentinel jumps into view (600px margin), and the
        // observer fired three times while that first fetch was still
        // in flight. Each call returned at once — isLoading — but the
        // budget was already gone, so scrolling never loaded again and
        // the grid sat at 30 of 49.
        void loadMore().then((fetched) => {
          if (fetched) autoLoadsRef.current += 1
        })
      },
      // Start fetching well before the button scrolls into view.
      { rootMargin: "600px 0px" },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, isLoading, loadMore])


  const [currentPhotoIndexes, setCurrentPhotoIndexes] = useState<Record<string, number>>({})

  // Sort is applied server-side via useProjectsQuery so it stays stable
  // across pagination; the UI just consumes the already-ordered list.
  const sortedProjects = projects as DiscoverProject[]

  // ── heading ─────────────────────────────────────────────────────────────────

  const displayCount = total > sortedProjects.length ? total : sortedProjects.length

  // The H1 above already describes the filter state, so the count line
  // stays minimal: "3 projecten".
  const headingText = gridLocale === "nl"
    ? (displayCount === 1 ? "project" : "projecten")
    : (displayCount === 1 ? "project" : "projects")

  // ── photo navigation ─────────────────────────────────────────────────────────

  const navigatePhoto = (projectId: string, direction: "prev" | "next", total: number) => {
    setCurrentPhotoIndexes((prev) => {
      const current = prev[projectId] ?? 0
      const next =
        direction === "next"
          ? (current + 1) % total
          : (current - 1 + total) % total
      return { ...prev, [projectId]: next }
    })
  }

  // ── render ───────────────────────────────────────────────────────────────────

  return (
    <div className="discover-results">
      <div className="wrap">

        {/* Result meta */}
        <div className="discover-results-meta" style={{ justifyContent: "space-between" }}>
          <p className="discover-results-count">
            <strong style={{ fontWeight: 500, color: "var(--arco-black)" }}>
              {(total > sortedProjects.length ? total : sortedProjects.length).toLocaleString()}
            </strong>{" "}
            {headingText}
          </p>
          <SortLinks options={SORT_OPTIONS} current={sortBy} onChange={onSortChange} />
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
            }}
          >
            {error}
          </div>
        )}

        {/* Grid */}
        <div className="discover-grid">
          {sortedProjects.map((project) => {
            const pid = project.id ?? ""
            return (
              <ProjectCard
                key={pid || Math.random()}
                project={project}
                selectedSpace={selectedSpace}
                currentPhotoIndex={currentPhotoIndexes[pid] ?? 0}
                onNavigate={(dir, total) => navigatePhoto(pid, dir, total)}
                taxonomyLabelMap={taxonomyLabelMap}
                spacePhotoOverride={pid ? spacePhotoOverrides[pid] : undefined}
                isSaved={pid ? savedProjectIds.has(pid) : false}
                isMutating={pid ? mutatingProjectIds.has(pid) : false}
                onToggleSave={() => {
                  if (!pid) return
                  if (savedProjectIds.has(pid)) removeProject(pid)
                  else saveProject(pid)
                }}
              />
            )
          })}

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

        {!isLoading && sortedProjects.length === 0 && !error && (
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
              disabled={isLoading}
            >
              {t("load_more")}
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── ProjectCard ───────────────────────────────────────────────────────────────

interface ProjectCardProps {
  project: DiscoverProject
  selectedSpace: string
  currentPhotoIndex: number
  onNavigate: (dir: "prev" | "next", total: number) => void
  taxonomyLabelMap: Map<string, string>
  spacePhotoOverride?: { url: string; alt?: string | null }
  isSaved: boolean
  isMutating: boolean
  onToggleSave: () => void
}

function ProjectCard({
  project,
  selectedSpace,
  currentPhotoIndex,
  onNavigate,
  taxonomyLabelMap,
  spacePhotoOverride,
  isSaved,
  isMutating,
  onToggleSave,
}: ProjectCardProps) {
  const t = useTranslations("common")
  const locale = useLocale()
  // Swipen op een touchscherm (geen pijlen daar): horizontaal vegen wisselt
  // de foto; de tik die daarop volgt opent het project dan niet.
  const touch = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const photos = project.photos ?? []
  const hasMultiplePhotos = photos.length > 1

  // Resolve which image to show
  const resolveImage = (): { src: string; alt: string } => {
    if (selectedSpace) {
      // Override from server fetch (for client-side loaded projects without photos array)
      if (spacePhotoOverride) {
        return { src: spacePhotoOverride.url, alt: spacePhotoOverride.alt ?? project.title ?? "" }
      }
      // Match from SSR-loaded photos array
      const match = photos.find((p) => p.space === selectedSpace)
      if (match) return { src: match.url, alt: match.alt ?? project.title ?? "" }
    }
    const current = photos[currentPhotoIndex]
    if (current) return { src: current.url, alt: current.alt ?? project.title ?? "" }
    return {
      src: project.primary_photo_url ?? "/placeholder.svg",
      alt: project.title ?? t("project"),
    }
  }

  const [shareOpen, setShareOpen] = useState(false)

  const { src, alt } = resolveImage()

  // Wisselen van foto schuift: bij "volgende" komt de nieuwe foto van rechts
  // en gaat de oude naar links, bij "vorige" andersom. `slide` houdt de
  // vertrekkende foto vast tot zijn animatie klaar is.
  const [slide, setSlide] = useState<{ from: string; dir: "prev" | "next"; key: number } | null>(null)
  // De binnenkomende foto houdt zijn schuifklasse ook na afloop: de klasse
  // weghalen zou de gewone infade opnieuw starten (een flits).
  const [enter, setEnter] = useState<{ dir: "prev" | "next"; key: number } | null>(null)
  const go = (dir: "prev" | "next") => {
    const key = Date.now()
    setSlide({ from: src, dir, key })
    setEnter({ dir, key })
    onNavigate(dir, photos.length)
  }

  // Prefer the category slug for translation (slugs are stable), falling
  // back to the English name, then to the filter-context label map. When the
  // project hasn't been assigned a category row (primary_category is null),
  // fall back to projects.building_type which stores the same slug set
  // ("villa", "house", "apartment", …).
  const rawCategory = project.primary_category_slug ?? project.primary_category
  // Een deelproject (kind = 'partial') "is" zijn ruimte — Keuken, Tuin —
  // waar een architectuurproject zijn gebouwtype is. Het type van een
  // deelproject is context en komt niet op de kaart.
  const isPartial = (project as { kind?: string | null }).kind === "partial"
  const primarySpaceSlug = (project as { primary_space_slug?: string | null }).primary_space_slug ?? null
  const projectTypeLabel = isPartial
    ? spaceLabelSingular(primarySpaceSlug, locale)
    : rawCategory
    ? (translateCategoryName(rawCategory, locale)
        ?? taxonomyLabelMap.get(rawCategory)
        ?? rawCategory)
    : (project.building_type
        ? (translateBuildingType(project.building_type as any, locale) ?? project.building_type)
        : null)

  // Buiten Nederland staat het land erbij ("Dubai, Verenigde Arabische
  // Emiraten"); in Nederland alleen de plaats (migratie 385).
  const countryCode = (project as { country_code?: string | null }).country_code ?? "NL"
  const countryLabel = countryCode !== "NL"
    ? (() => { try { return new Intl.DisplayNames([locale], { type: "region" }).of(countryCode) ?? null } catch { return null } })()
    : null
  // Arco Public: de naam van de plek vóór de plaats ("Hotel · Hotel Casa,
  // Amsterdam"), migratie 390.
  const venueName = (project as { venue_name?: string | null }).venue_name ?? null
  const placeLabel = [venueName, project.location && cityLabel(project.location, locale), countryLabel].filter(Boolean).join(", ")
  const subtitleParts = [projectTypeLabel, placeLabel].filter(Boolean)
  const cardSubtitle = subtitleParts.join(" · ")

  return (
    <>
      <Link
        href={`/projects/${project.slug}`}
        className="discover-card"
      >
        {/* Image */}
        <div
          className="discover-card-image-wrap"
          style={{ touchAction: "pan-y" }}
          onTouchStart={(e) => { const t0 = e.touches[0]; touch.current = t0 ? { x: t0.clientX, y: t0.clientY } : null; swiped.current = false }}
          onTouchEnd={(e) => {
            const start = touch.current, end = e.changedTouches[0]
            touch.current = null
            if (!start || !end || !hasMultiplePhotos || selectedSpace) return
            const dx = end.clientX - start.x, dy = end.clientY - start.y
            if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return
            swiped.current = true
            go(dx < 0 ? "next" : "prev")
          }}
          onClickCapture={(e) => { if (swiped.current) { e.preventDefault(); e.stopPropagation(); swiped.current = false } }}
        >
          <div className="discover-card-image-layer">
            {/*
              CLS fix: declare width/height so the browser reserves space
              before the image loads. The wrapper already has aspect-ratio
              4/3 in CSS, but the inner <img> without dimensions still
              shifts a few pixels per card as the browser computes its
              intrinsic size — and with 12 cards in a 4x3 grid that adds
              up to a real CLS hit on the listing page (PostHog P75 = 0.6
              on /nl/projects).

              Removed `key={src}`: it forced a full element remount on
              every photo navigation, which briefly empties the slot and
              triggers another shift cycle. The src change is enough to
              make React swap the underlying URL.
            */}
            {slide && (
              // De vertrekkende foto, tot hij uit beeld geschoven is.
              <img
                key={`out-${slide.key}`}
                src={slide.from}
                alt=""
                aria-hidden="true"
                width={600}
                height={450}
                className={`card-slide card-slide-out-${slide.dir}`}
                onAnimationEnd={() => setSlide(null)}
              />
            )}
            <img
              // Tijdens het schuiven een eigen key, zodat de animatie bij
              // elke wissel opnieuw start; de laag is absoluut gepositioneerd,
              // dus dit verschuift niets in de pagina.
              key={enter ? `in-${enter.key}` : "still"}
              src={src}
              alt={alt}
              width={600}
              height={450}
              loading="lazy"
              decoding="async"
              className={enter ? `card-slide card-slide-in-${enter.dir}` : undefined}
            />
          </div>

          {/* Hover nav arrows — hidden when space filter locks to a single photo */}
          {hasMultiplePhotos && !selectedSpace && (
            <div className="discover-card-nav-arrows">
              <button
                className="discover-card-nav-arrow"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  go("prev")
                }}
                aria-label="Previous image"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                className="discover-card-nav-arrow"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  go("next")
                }}
                aria-label="Next image"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}

          {/* Photo dots indicator */}
          {hasMultiplePhotos && !selectedSpace && (
            <div className="discover-card-dots">
              {photos.map((_, i) => (
                <span key={i} className={`discover-card-dot${i === currentPhotoIndex ? " active" : ""}`} />
              ))}
            </div>
          )}

          {/* Save + Share (+ admin-only featured star) */}
          <div className="discover-card-actions" data-saved={isSaved}>
            {project.id && (
              <AdminFeatureStar
                entity="project"
                entityId={project.id}
                initialFeatured={Boolean(project.is_featured)}
              />
            )}
            <button
              className="discover-card-action-btn"
              data-saved={isSaved}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggleSave() }}
              aria-pressed={isSaved}
              aria-label={isSaved ? "Unsave project" : "Save project"}
              disabled={isMutating}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill={isSaved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
              </svg>
            </button>
            <button
              className="discover-card-action-btn"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setShareOpen(true)
              }}
              aria-label="Share project"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8" /><polyline points="16 6 12 2 8 6" /><line x1="12" y1="2" x2="12" y2="15" />
              </svg>
            </button>
          </div>
        </div>

        {/* Text — two rows max below the image: title, then type ·
            location · studio on one line (studio keeps its teal accent). */}
        <h3 className="discover-card-title">{project.title}</h3>
        {(cardSubtitle || project.professional_name) && (
          <p className="discover-card-sub truncate">
            {cardSubtitle}
            {cardSubtitle && project.professional_name && " · "}
            {project.professional_name && (
              <span style={{ color: "var(--primary)" }}>{project.professional_name}</span>
            )}
          </p>
        )}
      </Link>

      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        title={project.title ?? t("project")}
        subtitle={cardSubtitle}
        imageUrl={src}
        shareUrl={`/projects/${project.slug}`}
      />
    </>
  )
}
