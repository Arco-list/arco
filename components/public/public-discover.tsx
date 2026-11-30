"use client"

import { useState } from "react"
import { useLocale } from "next-intl"
import { Link } from "@/i18n/navigation"

import { ProfessionalProjectCard } from "@/components/professional/professional-project-card"

export type PublicProject = {
  id: string
  slug: string | null
  title: string
  image: string | null
  /** Projecttype (categories.slug): hotel, restaurant-bar, … */
  type: string | null
  /** Het label daarvan, voor de kaart. */
  projectType: string | null
  location: string | null
  sector: "public"
}
export type PublicType = { slug: string; label: string; count: number }

/**
 * Het raster van arco public met de zes projecttypes als pillen, in de
 * stijl van de fototour. Een type zonder projecten staat er wel, uitgegrijsd:
 * zo zie je tijdens het vullen wat nog ontbreekt.
 */
export function PublicDiscover({ projects, types, initialType = null, space = null }: {
  projects: PublicProject[]
  types: PublicType[]
  /** ?type= uit het menu: met dat type open. */
  initialType?: string | null
  /** ?space= uit het menu: de ruimte waarop de server al gefilterd heeft. */
  space?: { label: string; clearHref: string } | null
}) {
  const nl = useLocale() === "nl"
  const [type, setType] = useState<string | null>(initialType && types.some((tp) => tp.slug === initialType) ? initialType : null)
  const shown = type ? projects.filter((p) => p.type === type) : projects

  return (
    <div className="wrap" style={{ paddingBottom: 80 }}>
      {space && (
        <p className="arco-body-text" style={{ marginBottom: 12 }}>
          {nl ? "Ruimte" : "Space"}: <strong style={{ fontWeight: 500 }}>{space.label}</strong>{" "}
          <Link href={space.clearHref} style={{ marginLeft: 6, color: "#6b6b68" }} aria-label={nl ? "Ruimtefilter wissen" : "Clear space filter"}>×</Link>
        </p>
      )}
      <div className="category-tags" role="tablist">
        <button type="button" role="tab" aria-selected={type === null} className={`category-tag ${type === null ? "active" : ""}`} onClick={() => setType(null)}>
          {nl ? "Alles" : "All"} <span style={{ opacity: 0.6 }}>{projects.length}</span>
        </button>
        {types.map((tp) => (
          <button
            key={tp.slug}
            type="button"
            role="tab"
            aria-selected={type === tp.slug}
            disabled={tp.count === 0}
            className={`category-tag ${type === tp.slug ? "active" : ""}`}
            style={tp.count === 0 ? { opacity: 0.45, cursor: "default" } : undefined}
            onClick={() => setType(type === tp.slug ? null : tp.slug)}
          >
            {tp.label} <span style={{ opacity: 0.6 }}>{tp.count}</span>
          </button>
        ))}
      </div>

      {shown.length > 0 ? (
        <div className="discover-grid">
          {shown.map((p) => <ProfessionalProjectCard key={p.id} project={p} />)}
        </div>
      ) : (
        <div style={{ border: "1px dashed var(--border)", borderRadius: 8, padding: "64px 24px", textAlign: "center" }}>
          <p className="arco-section-title" style={{ marginBottom: 8 }}>{nl ? "Nog geen projecten" : "No projects yet"}</p>
          <p className="arco-body-text" style={{ maxWidth: 420, margin: "0 auto" }}>
            {nl
              ? "Inventariseer de projecten van een bedrijf in /admin/companies, importeer de hotels, horeca, winkels en kantoren, en zet ze live."
              : "Inventory a company's projects in /admin/companies, import the hotels, restaurants, shops and offices, and publish them."}
          </p>
        </div>
      )}
    </div>
  )
}
