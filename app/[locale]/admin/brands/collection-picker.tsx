"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, X } from "lucide-react"
import { toast } from "sonner"

import { chooseCollectionCandidates, listCollectionCandidates, type CollectionCandidate } from "./collection-actions"

/**
 * Keuze na de inventarisatie: alle gevonden collecties van een merk als
 * liggende kaarten (drie naast elkaar, twee op een telefoon), nieuw
 * gevonden vooraf aangevinkt. Kop zoals "Merk toevoegen" (titel en kruisje
 * op één rij), daaronder pillen om op nieuw of al toegevoegd te filteren,
 * met Alles/Geen op dezelfde hoogte; onderaan alleen de knop om toe te
 * voegen (sluiten gaat met het kruisje). Wat je toevoegt wordt
 * meteen een collectie (op /products met het overzichtsbeeld) en gaat de
 * ophaalrij in voor omschrijving, producten en sfeerbeelden. Al
 * toegevoegde collecties staan erbij, uitgegrijsd.
 */
export function CollectionPicker({ brand, onClose, onDone }: { brand: { id: string; name: string }; onClose: () => void; onDone: () => void }) {
  const [candidates, setCandidates] = useState<CollectionCandidate[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  // Filter op de pillen: null = alles, anders alleen nieuw of al toegevoegd.
  const [view, setView] = useState<"new" | "added" | null>(null)

  useEffect(() => {
    let alive = true
    void listCollectionCandidates(brand.id).then((res) => {
      if (!alive) return
      if ("error" in res) { toast.error(res.error); onClose(); return }
      // Op naam, zodat je een collectie snel terugvindt.
      setCandidates([...res.candidates].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })))
      setSelected(new Set(res.candidates.filter((c) => c.status === "found").map((c) => c.id)))
    })
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brand.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose, saving])

  const open = useMemo(() => (candidates ?? []).filter((c) => c.status === "found"), [candidates])
  const added = (candidates ?? []).length - open.length
  const shown = (candidates ?? []).filter((c) => view === null || (view === "new" ? c.status === "found" : c.status === "chosen"))
  const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })

  // Meteen dicht: het toevoegen loopt op de achtergrond door. Eerst een
  // gewone melding die vanzelf verdwijnt (geen draaiende melding die blijft
  // staan); als het klaar is volgt een tweede.
  const submit = () => {
    const ids = Array.from(selected)
    onClose()
    toast(`Adding ${ids.length} ${ids.length === 1 ? "collection" : "collections"} to ${brand.name}`, {
      description: "This runs in the background — you can keep working.",
    })
    void chooseCollectionCandidates(brand.id, ids).then((res) => {
      if ("error" in res) { toast.error(`${brand.name}: ${res.error}`); return }
      toast.success(`${res.added} ${res.added === 1 ? "collection" : "collections"} added to ${brand.name}`, {
        description: "Details and photos are being fetched in the background.",
      })
      onDone()
    })
  }

  return (
    <div className="popup-overlay" onClick={() => !saving && onClose()}>
      <style>{`
        .picker-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px 16px; }
        @media (max-width: 640px) { .picker-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; } }
        /* Zijmarges als de pagina's (.wrap): 28px, mobiel 24px, telefoon 16px. */
        .picker-x { padding-left: 28px; padding-right: 28px; }
        @media (max-width: 768px) { .picker-x { padding-left: 24px; padding-right: 24px; } }
        @media (max-width: 480px) { .picker-x { padding-left: 16px; padding-right: 16px; } }
      `}</style>
      <div
        className="popup-card"
        role="dialog"
        aria-modal="true"
        aria-label={`Collections of ${brand.name}`}
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 820, width: "calc(100% - 32px)", padding: 0, display: "flex", flexDirection: "column", maxHeight: "calc(100dvh - 48px)", overflow: "hidden" }}
      >
        {/* Kop: titel en kruisje op één rij, zoals "Merk toevoegen". */}
        <div className="picker-x" style={{ paddingTop: 28 }}>
          <div className="popup-header" style={{ marginBottom: 20 }}>
            <h3 className="arco-section-title">Collections of {brand.name}</h3>
            <button type="button" className="popup-close" onClick={onClose} aria-label="Close" disabled={saving}><X size={18} /></button>
          </div>
          {/* Pillen om te filteren, Alles/Geen op dezelfde hoogte. */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", paddingBottom: 16, borderBottom: "1px solid #f0f0ee" }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {candidates == null ? (
                <span className="text-xs text-[#6b6b68]">Loading…</span>
              ) : (
                <>
                  <button type="button" className="filter-pill" data-active={view === "new" ? "true" : undefined} onClick={() => setView(view === "new" ? null : "new")} style={{ fontSize: 13 }} disabled={open.length === 0}>
                    {open.length} new
                  </button>
                  {added > 0 && (
                    <button type="button" className="filter-pill" data-active={view === "added" ? "true" : undefined} onClick={() => setView(view === "added" ? null : "added")} style={{ fontSize: 13 }}>
                      {added} added
                    </button>
                  )}
                </>
              )}
            </div>
            {open.length > 0 && view !== "added" && (
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <button type="button" className="text-[13px] text-[#016D75] hover:underline" onClick={() => setSelected(new Set(open.map((c) => c.id)))}>Select all</button>
                <button type="button" className="text-[13px] text-[#6b6b68] hover:underline" onClick={() => setSelected(new Set())}>None</button>
              </div>
            )}
          </div>
        </div>

        <div className="picker-x" style={{ overflowY: "auto", paddingTop: 20, paddingBottom: 20, flex: 1 }}>
          {candidates == null ? null : candidates.length === 0 ? (
            <p className="text-sm text-[#6b6b68]" style={{ padding: "32px 0", textAlign: "center" }}>No collections were found on this brand's site.</p>
          ) : (
            <div className="picker-grid">
              {shown.map((c) => {
                const isAdded = c.status === "chosen"
                const checked = isAdded || selected.has(c.id)
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={isAdded || saving}
                    onClick={() => toggle(c.id)}
                    title={c.description ?? c.name}
                    // Inhoud bovenaan: een knop centreert zijn inhoud anders
                    // verticaal, en kaarten met en zonder categorieregel
                    // liepen dan scheef.
                    style={{ display: "flex", flexDirection: "column", justifyContent: "flex-start", alignSelf: "start", textAlign: "left", background: "none", border: 0, padding: 0, cursor: isAdded ? "default" : "pointer", opacity: isAdded ? 0.5 : 1 }}
                  >
                    <div style={{ position: "relative", width: "100%", aspectRatio: "4 / 3", background: "#f5f5f4", borderRadius: 4, overflow: "hidden", outline: checked && !isAdded ? "2px solid #1c1c1a" : "1px solid #ececea", outlineOffset: -1 }}>
                      {c.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.imageUrl} alt={c.name} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      )}
                      <span style={{ position: "absolute", top: 8, left: 8, width: 20, height: 20, borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", background: checked ? "#1c1c1a" : "rgba(255,255,255,.92)", border: checked ? "none" : "1px solid #c4c4c2" }}>
                        {checked && <Check size={13} color="#fff" strokeWidth={2.5} />}
                      </span>
                      {isAdded && <span className="text-[10px]" style={{ position: "absolute", bottom: 8, left: 8, background: "#fff", padding: "2px 6px", borderRadius: 3 }}>Added</span>}
                    </div>
                    <div className="text-[13px]" style={{ marginTop: 8, fontWeight: 500, color: "#1c1c1a" }}>{c.name}</div>
                    {(c.category || c.productCount > 0) && (
                      <div className="text-[12px] text-[#a1a1a0]">
                        {[c.category, c.productCount > 0 ? `${c.productCount} ${c.productCount === 1 ? "product" : "products"}` : null].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Alleen toevoegen; sluiten gaat met het kruisje. */}
        <div className="picker-x" style={{ paddingTop: 14, paddingBottom: "calc(14px + env(safe-area-inset-bottom))", borderTop: "1px solid #f0f0ee", display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="btn-primary" onClick={() => void submit()} disabled={saving || selected.size === 0} style={{ fontSize: 13 }}>
            {saving ? "Adding…" : `Add ${selected.size} ${selected.size === 1 ? "collection" : "collections"}`}
          </button>
        </div>
      </div>
    </div>
  )
}
