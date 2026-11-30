"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, ExternalLink, X } from "lucide-react"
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

export function ProjectPicker({ company, onClose, onDone }: { company: { id: string; name: string }; onClose: () => void; onDone: () => void }) {
  const [candidates, setCandidates] = useState<ProjectCandidate[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [view, setView] = useState<"new" | "added" | "failed" | null>(null)
  const [kindView, setKindView] = useState<string | null>(null)
  const [abroadOnly, setAbroadOnly] = useState(false)

  useEffect(() => {
    let alive = true
    void listProjectCandidates(company.id).then((res) => {
      if (!alive) return
      if ("error" in res) { toast.error(res.error); onClose(); return }
      setCandidates(res.candidates)
      // Woningen in het eigen land vooraf aangevinkt (zonder soort of land:
      // oude inventarisatie, ook). Buitenland en de rest kies je zelf.
      setSelected(new Set(res.candidates.filter((c) => c.status === "found" && (c.kind ?? "residential") === "residential" && !c.abroad).map((c) => c.id)))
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
  const added = all.filter((c) => c.status === "imported" || c.status === "chosen").length
  const selectable = [...fresh, ...failed]
  const abroadCount = all.filter((c) => c.abroad).length
  const shown = all.filter((c) => (kindView === null || kindOf(c) === kindView) && (!abroadOnly || c.abroad) && (view === null
    || (view === "new" && c.status === "found")
    || (view === "failed" && c.status === "failed")
    || (view === "added" && (c.status === "imported" || c.status === "chosen"))))
  // Soorten met hun aantal, in vaste volgorde; alleen tonen als er meer dan één is.
  const kinds = KIND_ORDER.map((k) => ({ k, n: all.filter((c) => kindOf(c) === k).length })).filter((x) => x.n > 0)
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
                  <button type="button" className="filter-pill" data-active={view === "new" ? "true" : undefined} onClick={() => setView(view === "new" ? null : "new")} style={{ fontSize: 13 }} disabled={fresh.length === 0}>
                    {fresh.length} new
                  </button>
                  {added > 0 && (
                    <button type="button" className="filter-pill" data-active={view === "added" ? "true" : undefined} onClick={() => setView(view === "added" ? null : "added")} style={{ fontSize: 13 }}>
                      {added} added
                    </button>
                  )}
                  {failed.length > 0 && (
                    <button type="button" className="filter-pill" data-active={view === "failed" ? "true" : undefined} onClick={() => setView(view === "failed" ? null : "failed")} style={{ fontSize: 13 }}>
                      {failed.length} failed
                    </button>
                  )}
                  {kinds.length > 1 && (
                    <>
                      <span aria-hidden style={{ width: 1, alignSelf: "stretch", background: "#e5e5e3", margin: "0 4px" }} />
                      {kinds.map(({ k, n }) => (
                        <button key={k} type="button" className="filter-pill" data-active={kindView === k ? "true" : undefined} onClick={() => setKindView(kindView === k ? null : k)} style={{ fontSize: 13 }}>
                          {n} {KIND_LABEL[k].toLowerCase()}
                        </button>
                      ))}
                    </>
                  )}
                  {abroadCount > 0 && (
                    <button type="button" className="filter-pill" data-active={abroadOnly ? "true" : undefined} onClick={() => setAbroadOnly(!abroadOnly)} style={{ fontSize: 13 }}>
                      {abroadCount} abroad
                    </button>
                  )}
                </>
              )}
            </div>
            {selectable.length > 0 && view !== "added" && (
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <button type="button" className="text-[13px] text-[#016D75] hover:underline" onClick={() => setSelected(new Set(shown.filter((c) => c.status === "found" || c.status === "failed").map((c) => c.id)))}>Select all</button>
                <button type="button" className="text-[13px] text-[#6b6b68] hover:underline" onClick={() => { const off = new Set(shown.map((c) => c.id)); setSelected((prev) => new Set([...prev].filter((id) => !off.has(id)))) }}>None</button>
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
                const checked = isAdded || selected.has(c.id)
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
                    aria-disabled={isAdded}
                    tabIndex={isAdded ? -1 : 0}
                    onClick={() => { if (!isAdded) toggle(c.id) }}
                    onKeyDown={(e) => { if (!isAdded && (e.key === " " || e.key === "Enter")) { e.preventDefault(); toggle(c.id) } }}
                    title={c.error ? `${c.title} — ${c.error}` : undefined}
                    style={{ display: "flex", flexDirection: "column", justifyContent: "flex-start", alignSelf: "start", textAlign: "left", cursor: isAdded ? "default" : "pointer" }}
                  >
                    <div style={{ opacity: isAdded ? 0.5 : 1 }}>
                    <div style={{ position: "relative", width: "100%", aspectRatio: "4 / 3", background: "#f5f5f4", borderRadius: 4, overflow: "hidden", outline: checked && !isAdded ? "2px solid #1c1c1a" : "1px solid #ececea", outlineOffset: -1 }}>
                      {c.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.imageUrl} alt={c.title} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      )}
                      <span style={{ position: "absolute", top: 8, left: 8, width: 20, height: 20, borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", background: checked ? "#1c1c1a" : "rgba(255,255,255,.92)", border: checked ? "none" : "1px solid #c4c4c2" }}>
                        {checked && <Check size={13} color="#fff" strokeWidth={2.5} />}
                      </span>
                      {badge && <span className="text-[10px]" style={{ position: "absolute", bottom: 8, left: 8, background: "#fff", padding: "2px 6px", borderRadius: 3, color: c.status === "failed" ? "#c0392b" : undefined }}>{badge}</span>}
                    </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, minWidth: 0 }}>
                      <span className="text-[13px]" style={{ fontWeight: 500, color: "#1c1c1a", opacity: isAdded ? 0.5 : 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</span>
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
                    <div className="text-[12px] text-[#a1a1a0]" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", opacity: isAdded ? 0.5 : 1 }}>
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
