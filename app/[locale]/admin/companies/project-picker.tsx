"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, ExternalLink, X } from "lucide-react"
import { toast } from "sonner"

import { chooseProjectCandidates, listProjectCandidates, type ProjectCandidate } from "./project-inventory-actions"

/**
 * Keuze na het inventariseren van de projecten van een bedrijf, zoals de
 * collectiekiezer bij merken: liggende kaarten (drie naast elkaar, twee op
 * een telefoon), pillen om te filteren. Alles wordt opgehaald, met het soort
 * project (migratie 381); alleen nieuw gevonden woningen staan vooraf
 * aangevinkt, de rest (kantoren, horeca, winkels) kies je zelf.
 * Wat je kiest gaat op de achtergrond door de gewone projectimport en
 * verschijnt als "In progress" bij het bedrijf. Al toegevoegde projecten
 * staan erbij, uitgegrijsd; mislukte kun je opnieuw kiezen.
 */
const KIND_LABEL: Record<string, string> = {
  residential: "Residential", hotel: "Hotel", "restaurant-bar": "Restaurant & bar", shop: "Shop", office: "Office",
  "wellness-sport": "Wellness & sport", "culture-public": "Culture & public", other: "Other",
}
const KIND_ORDER = ["residential", "hotel", "restaurant-bar", "shop", "office", "wellness-sport", "culture-public", "other"]
const kindOf = (c: ProjectCandidate) => c.kind ?? "other"
const countryName = (code: string) => {
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code } catch { return code }
}

type FilterOption = { value: string; label: string; count: number }

/**
 * Een pil met een uitklaplijst, zoals de filterbalk op de discoverpagina's
 * (filter-pill / filter-dropdown): meerdere keuzes, niets gekozen = alles.
 */
function FilterPill({ label, options, selected, onToggle, open, onOpenChange }: {
  label: string
  options: FilterOption[]
  selected: Set<string>
  onToggle: (value: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOpenChange(false) }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open, onOpenChange])
  return (
    <div ref={ref} className="filter-pill-group" style={{ position: "relative" }}>
      <button
        type="button"
        className="filter-pill"
        data-active={selected.size > 0}
        data-open={open}
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        style={{ fontSize: 13 }}
      >
        {label}
        {selected.size > 0 && <span className="filter-pill-badge">{selected.size}</span>}
        <ChevronDown size={14} className="filter-pill-chevron" />
      </button>
      <div className="filter-dropdown" data-open={open} role="listbox" aria-multiselectable="true">
        {options.map((o) => {
          const checked = selected.has(o.value)
          return (
            <div
              key={o.value}
              role="option"
              aria-selected={checked}
              tabIndex={0}
              className="filter-dropdown-option"
              data-checked={checked}
              onClick={() => onToggle(o.value)}
              onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onToggle(o.value) } }}
            >
              <div className="filter-dropdown-option-left">
                <div className="filter-checkbox">{checked && <Check size={11} strokeWidth={3} />}</div>
                <span className="filter-dropdown-label">{o.label}</span>
              </div>
              <span style={{ fontSize: 12, color: "#a1a1a0", marginLeft: "auto", paddingLeft: 16, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{o.count}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

type Status = "new" | "added" | "failed"
const statusOf = (c: ProjectCandidate): Status => (c.status === "found" ? "new" : c.status === "failed" ? "failed" : "added")
const STATUS_LABEL: Record<Status, string> = { new: "New", added: "Added", failed: "Failed" }
/** Land als sleutel; zonder land "unknown". */
const placeOf = (c: ProjectCandidate) => c.country ?? "unknown"

export function ProjectPicker({ company, onClose, onDone }: { company: { id: string; name: string }; onClose: () => void; onDone: () => void }) {
  const [candidates, setCandidates] = useState<ProjectCandidate[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // De drie filters: niets gekozen = alles.
  const [statuses, setStatuses] = useState<Set<string>>(new Set())
  const [kindsSel, setKindsSel] = useState<Set<string>>(new Set())
  const [places, setPlaces] = useState<Set<string>>(new Set())
  const [openFilter, setOpenFilter] = useState<"status" | "type" | "location" | null>(null)

  useEffect(() => {
    let alive = true
    void listProjectCandidates(company.id).then((res) => {
      if (!alive) return
      if ("error" in res) { toast.error(res.error); onClose(); return }
      setCandidates(res.candidates)
      // Woningen vooraf aangevinkt, ook in het buitenland: die staan gewoon in
      // de woonfeed (migratie 385). Zonder soort (oude inventarisatie) ook.
      // Renders niet: Arco toont gerealiseerd werk.
      setSelected(new Set(res.candidates.filter((c) => c.status === "found" && (c.kind ?? "residential") === "residential" && c.imagery !== "render").map((c) => c.id)))
    })
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const all = candidates ?? []
  const fresh = useMemo(() => all.filter((c) => c.status === "found"), [all])
  const failed = useMemo(() => all.filter((c) => c.status === "failed"), [all])
  const selectable = [...fresh, ...failed]
  const shown = all.filter((c) =>
    (statuses.size === 0 || statuses.has(statusOf(c)))
    && (kindsSel.size === 0 || kindsSel.has(kindOf(c)))
    && (places.size === 0 || places.has(placeOf(c))))
  const onlyAdded = statuses.size === 1 && statuses.has("added")

  // Opties met hun aantal (over alle gevonden projecten); lege vallen weg.
  const statusOptions: FilterOption[] = (["new", "added", "failed"] as Status[])
    .map((st) => ({ value: st, label: STATUS_LABEL[st], count: all.filter((c) => statusOf(c) === st).length }))
    .filter((o) => o.count > 0)
  const typeOptions: FilterOption[] = KIND_ORDER
    .map((k) => ({ value: k, label: KIND_LABEL[k], count: all.filter((c) => kindOf(c) === k).length }))
    .filter((o) => o.count > 0)
  // Landen: het land van het bedrijf eerst (de meeste projecten), dan op
  // aantal; onbekend achteraan.
  const placeCounts = new Map<string, number>()
  for (const c of all) placeCounts.set(placeOf(c), (placeCounts.get(placeOf(c)) ?? 0) + 1)
  const locationOptions: FilterOption[] = Array.from(placeCounts.entries())
    .sort(([a, na], [b, nb]) => (a === "unknown" ? 1 : b === "unknown" ? -1 : nb - na))
    .map(([code, n]) => ({ value: code, label: code === "unknown" ? "Unknown" : countryName(code), count: n }))
  const toggleIn = (set: (fn: (prev: Set<string>) => Set<string>) => void) => (value: string) =>
    set((prev) => { const next = new Set(prev); if (next.has(value)) next.delete(value); else next.add(value); return next })
  const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })

  // Meteen dicht: de import loopt op de achtergrond.
  const submit = () => {
    const ids = Array.from(selected)
    onClose()
    void chooseProjectCandidates(company.id, ids).then((res) => {
      if ("error" in res) { toast.error(`${company.name}: ${res.error}`); return }
      toast.success(`Importing ${res.queued} ${res.queued === 1 ? "project" : "projects"} for ${company.name}`, {
        description: "They appear as In progress on the company page, one by one.",
      })
      onDone()
    })
  }

  return (
    <div className="popup-overlay" onClick={onClose}>
      <style>{`
        .picker-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px 16px; }
        @media (max-width: 640px) { .picker-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; } }
        .picker-x { padding-left: 28px; padding-right: 28px; }
        @media (max-width: 768px) { .picker-x { padding-left: 24px; padding-right: 24px; } }
        @media (max-width: 480px) { .picker-x { padding-left: 16px; padding-right: 16px; } }
      `}</style>
      <div
        className="popup-card"
        role="dialog"
        aria-modal="true"
        aria-label={`Projects of ${company.name}`}
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 820, width: "calc(100% - 32px)", padding: 0, display: "flex", flexDirection: "column", maxHeight: "calc(100dvh - 48px)", overflow: "hidden" }}
      >
        <div className="picker-x" style={{ paddingTop: 28 }}>
          <div className="popup-header" style={{ marginBottom: 20 }}>
            <h3 className="arco-section-title">Projects of {company.name}</h3>
            <button type="button" className="popup-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", paddingBottom: 16, borderBottom: "1px solid #f0f0ee" }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {candidates == null ? (
                <span className="text-xs text-[#6b6b68]">Loading…</span>
              ) : (
                <>
                  <FilterPill label="Status" options={statusOptions} selected={statuses} onToggle={toggleIn(setStatuses)}
                    open={openFilter === "status"} onOpenChange={(o) => setOpenFilter(o ? "status" : null)} />
                  <FilterPill label="Type" options={typeOptions} selected={kindsSel} onToggle={toggleIn(setKindsSel)}
                    open={openFilter === "type"} onOpenChange={(o) => setOpenFilter(o ? "type" : null)} />
                  <FilterPill label="Location" options={locationOptions} selected={places} onToggle={toggleIn(setPlaces)}
                    open={openFilter === "location"} onOpenChange={(o) => setOpenFilter(o ? "location" : null)} />
                  {(statuses.size + kindsSel.size + places.size) > 0 && (
                    <button type="button" className="text-[13px] text-[#6b6b68] hover:underline" style={{ alignSelf: "center", marginLeft: 4 }}
                      onClick={() => { setStatuses(new Set()); setKindsSel(new Set()); setPlaces(new Set()) }}>
                      Clear
                    </button>
                  )}
                </>
              )}
            </div>
            {selectable.length > 0 && !onlyAdded && (
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <button type="button" className="text-[13px] text-[#016D75] hover:underline" onClick={() => setSelected(new Set(shown.filter((c) => (c.status === "found" || c.status === "failed") && c.imagery !== "render").map((c) => c.id)))}>Select all</button>
                <button type="button" className="text-[13px] text-[#6b6b68] hover:underline" onClick={() => setSelected(new Set())}>None</button>
              </div>
            )}
          </div>
        </div>

        <div className="picker-x" style={{ overflowY: "auto", paddingTop: 20, paddingBottom: 20, flex: 1 }}>
          {candidates == null ? null : candidates.length === 0 ? (
            <p className="text-sm text-[#6b6b68]" style={{ padding: "32px 0", textAlign: "center" }}>No projects were found on this company's site.</p>
          ) : (
            <div className="picker-grid">
              {shown.map((c) => {
                const isAdded = c.status === "imported" || c.status === "chosen"
                // Renders zijn niet te importeren: Arco toont gebouwd werk.
                const isRender = !isAdded && c.imagery === "render"
                const locked = isAdded || isRender
                const checked = isAdded || (!isRender && selected.has(c.id))
                const badge = c.status === "imported" ? "Added" : c.status === "chosen" ? "Importing…" : c.status === "failed" ? "Failed" : null
                let path = c.url
                try { path = decodeURIComponent(new URL(c.url).pathname) } catch { /* zoals het is */ }
                return (
                  // Een blok in plaats van een knop: naast de titel staat een
                  // link naar de projectpagina, en een link mag niet in een knop.
                  <div
                    key={c.id}
                    role="checkbox"
                    aria-checked={checked}
                    aria-disabled={locked}
                    tabIndex={locked ? -1 : 0}
                    onClick={() => { if (!locked) toggle(c.id) }}
                    onKeyDown={(e) => { if (!locked && (e.key === " " || e.key === "Enter")) { e.preventDefault(); toggle(c.id) } }}
                    title={c.error ? `${c.title} — ${c.error}` : undefined}
                    style={{ display: "flex", flexDirection: "column", justifyContent: "flex-start", alignSelf: "start", textAlign: "left", cursor: locked ? "default" : "pointer" }}
                  >
                    <div style={{ opacity: locked ? 0.5 : 1 }}>
                    <div style={{ position: "relative", width: "100%", aspectRatio: "4 / 3", background: "#f5f5f4", borderRadius: 4, overflow: "hidden", outline: checked && !locked ? "2px solid #1c1c1a" : "1px solid #ececea", outlineOffset: -1 }}>
                      {c.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.imageUrl} alt={c.title} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      )}
                      {!isRender && <span style={{ position: "absolute", top: 8, left: 8, width: 20, height: 20, borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", background: checked ? "#1c1c1a" : "rgba(255,255,255,.92)", border: checked ? "none" : "1px solid #c4c4c2" }}>
                        {checked && <Check size={13} color="#fff" strokeWidth={2.5} />}
                      </span>}
                      {/* Linksonder: de status (Added, Failed) en "Render" — dat
                          laatste in de stijl van het Eigenaar-label op de
                          projectkaarten (company-edit). */}
                      {(badge || c.imagery === "render") && (
                        <div style={{ position: "absolute", bottom: 8, left: 8, display: "flex", gap: 6, alignItems: "center" }}>
                          {badge && <span className="text-[10px]" style={{ background: "#fff", padding: "2px 6px", borderRadius: 3, color: c.status === "failed" ? "#c0392b" : undefined }}>{badge}</span>}
                          {c.imagery === "render" && (
                            <span
                              title="This looks like a render, not a photo of a built project — renders can't be imported"
                              style={{
                                display: "inline-flex", alignItems: "center",
                                fontSize: 11, fontWeight: 500, color: "#fff",
                                background: "rgba(0,0,0,.45)", borderRadius: 100,
                                padding: "4px 10px", letterSpacing: ".02em",
                                backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
                              }}
                            >
                              Render
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, minWidth: 0 }}>
                      <span className="text-[13px]" style={{ fontWeight: 500, color: "#1c1c1a", opacity: locked ? 0.5 : 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</span>
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        aria-label={`Open ${c.title} on the company's site`}
                        title={c.url}
                        className="text-[#a1a1a0] hover:text-[#016D75]"
                        style={{ display: "inline-flex", flexShrink: 0 }}
                      >
                        <ExternalLink size={13} />
                      </a>
                    </div>
                    <div className="text-[12px] text-[#a1a1a0]" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", opacity: locked ? 0.5 : 1 }}>
                      {[c.kind ? KIND_LABEL[c.kind] : null, c.abroad && c.country ? `${c.location ? `${c.location}, ` : ""}${countryName(c.country)}` : c.location].filter(Boolean).join(" · ") || path}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="picker-x" style={{ paddingTop: 14, paddingBottom: "calc(14px + env(safe-area-inset-bottom))", borderTop: "1px solid #f0f0ee", display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="btn-primary" onClick={submit} disabled={selected.size === 0} style={{ fontSize: 13 }}>
            {`Import ${selected.size} ${selected.size === 1 ? "project" : "projects"}`}
          </button>
        </div>
      </div>
    </div>
  )
}
