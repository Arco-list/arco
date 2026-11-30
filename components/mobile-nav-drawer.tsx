"use client"

import { useEffect, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { X } from "lucide-react"

import { Link } from "@/i18n/navigation"

/**
 * Het hamburgermenu op mobiel als paneel van links (zoals JamesEdition),
 * met dezelfde lade en achtergrond als "Alle filters" (.discover-drawer).
 * De navigatie is een boom zoals de soortfilter in die lade, zonder
 * vinkjes: elke rij is een link, het pijltje ernaast klapt het volgende
 * niveau uit (Producten › Meubels › Banken).
 *
 * Via een portal in <body>: de header is vast gepositioneerd en zou de
 * lade anders aan zichzelf ophangen.
 */
export type NavNode = {
  key: string
  label: string
  href?: string
  badge?: number
  icon?: ReactNode
  active?: boolean
  /** Opvallend (de link naar het hele overzicht): in de accentkleur. */
  accent?: boolean
  children?: NavNode[]
}

export function MobileNavDrawer({ open, onClose, title, nodes, footer }: {
  open: boolean
  onClose: () => void
  title: string
  nodes: NavNode[]
  /** Onder een lijn, los van de boom (Vermeld jouw bedrijf). */
  footer?: NavNode[]
}) {
  const [mounted, setMounted] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  useEffect(() => { setMounted(true) }, [])

  // Esc sluit; de pagina eronder scrolt niet mee.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow }
  }, [open, onClose])

  if (!mounted) return null

  const row = (node: NavNode, depth: number, siblings: NavNode[] = []): ReactNode => {
    const kids = node.children ?? []
    const isOpen = expanded[node.key] ?? false
    // Eén tegelijk open per niveau: een groep openen sluit zijn buren
    // (Professionals openen sluit Projecten).
    const toggle = () => setExpanded((prev) => {
      const next = { ...prev }
      for (const sib of siblings) next[sib.key] = false
      next[node.key] = !isOpen
      return next
    })
    // Zelfde letter als de navigatie in de header (text-sm, normaal,
    // #1c1c1a; actief in de accentkleur). De diepte zit in de inspringing.
    const labelStyle = {
      fontSize: 14,
      // Zoals de header: actief alleen in de accentkleur, niet vetter.
      fontWeight: 400,
      color: node.active || node.accent ? "var(--primary)" : "#1c1c1a",
    } as const
    const label = (
      <>
        {node.icon && <span style={{ display: "flex", width: 16, height: 16, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{node.icon}</span>}
        <span className="drawer-option-label" style={labelStyle}>{node.label}</span>
        {node.badge != null && node.badge > 0 && <span className="filter-pill-badge">{node.badge}</span>}
      </>
    )
    return (
      // Het hoogste niveau met een lijn eronder, zoals de kolommen in de footer.
      <div key={node.key} style={depth === 0 ? { borderBottom: "1px solid var(--arco-rule)" } : undefined}>
        <div className="drawer-option" style={{ paddingLeft: depth * 20, minHeight: depth === 0 ? 56 : 44 }}>
          {node.href ? (
            <Link href={node.href} className="drawer-option-left" onClick={onClose} style={{ textDecoration: "none" }}>{label}</Link>
          ) : (
            // Zonder eigen pagina (een groep): de hele rij klapt uit.
            <button type="button" className="drawer-option-left" onClick={toggle} style={{ background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer" }}>{label}</button>
          )}
          {kids.length > 0 && (
            <button type="button" className="drawer-option-expand" aria-expanded={isOpen} aria-label={node.label} onClick={toggle}>
              <svg width="7" height="11" viewBox="0 0 7 11" fill="none" aria-hidden style={{ transform: isOpen ? "rotate(90deg)" : "rotate(0)", transition: "transform 0.2s" }}>
                <path d="M1.5 1.5l4 4-4 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
        {isOpen && <div style={depth === 0 ? { paddingBottom: 12 } : undefined}>{kids.map((k) => row(k, depth + 1, kids))}</div>}
      </div>
    )
  }

  return createPortal(
    <>
      <div className="discover-drawer-backdrop" data-open={open} onClick={onClose} aria-hidden="true" />
      <aside className="discover-drawer mobile-nav-drawer" data-open={open} role="dialog" aria-modal="true" aria-label={title} aria-hidden={!open}>
        {/* Even hoog als de header (57px): het logo links op de plek van de
            pagina-marge (naar home), het kruisje rechts. */}
        <div className="discover-drawer-header mobile-nav-head">
          <Link href="/" onClick={onClose} aria-label="Arco" style={{ display: "flex" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/arco-logo-white.svg" alt="Arco" width={48} height={17} style={{ width: 48, height: "auto", filter: "brightness(0)" }} />
          </Link>
          <button type="button" className="discover-drawer-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="discover-drawer-body mobile-nav-body">
          <div className="drawer-option-list">{nodes.map((n) => row(n, 0, nodes))}</div>
          {footer && footer.length > 0 && (
            <div className="drawer-option-list">
              {footer.map((n) => row(n, 0, footer))}
            </div>
          )}
        </div>
      </aside>
    </>,
    document.body,
  )
}
