"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"

import { ProfessionalProjectCard } from "./professional-project-card"

type Project = {
  id: string
  slug: string | null
  title: string
  location: string | null
  projectType: string | null
  image: string | null
  sector?: "residential" | "public"
}

/**
 * Het raster gerealiseerde projecten op de bedrijfspagina, met pillen
 * Alles · Wonen · Public zoals de fototour — alleen als het bedrijf werk in
 * beide sectoren heeft (migratie 387). Anders geen pillen: dan valt er
 * niets te kiezen en blijft de pagina zoals hij was.
 */
export function ProfessionalProjectsGrid({ projects }: { projects: Project[] }) {
  const t = useTranslations("professional_detail")
  const [view, setView] = useState<"all" | "residential" | "public">("all")
  const hasResidential = projects.some((p) => (p.sector ?? "residential") === "residential")
  const hasPublic = projects.some((p) => p.sector === "public")
  const showPills = hasResidential && hasPublic
  const shown = view === "all" ? projects : projects.filter((p) => (p.sector ?? "residential") === view)

  return (
    <>
      {showPills && (
        <div className="category-tags" role="tablist">
          {(["all", "residential", "public"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              className={`category-tag ${view === v ? "active" : ""}`}
              onClick={() => setView(v)}
            >
              {t(v === "all" ? "projects_filter_all" : v === "residential" ? "projects_filter_residential" : "projects_filter_public")}
            </button>
          ))}
        </div>
      )}
      <div className="discover-grid">
        {shown.map((project) => (
          <ProfessionalProjectCard key={project.id} project={project} />
        ))}
      </div>
    </>
  )
}
