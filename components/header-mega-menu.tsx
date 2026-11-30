"use client"

import { useEffect, useState } from "react"
import { Link } from "@/i18n/navigation"

import type { NavMenu, NavMenus } from "@/lib/nav-menu"
import type { Edition } from "@/lib/edition"

export type MegaKey = "projects" | "professionals" | "products"

/**
 * Het uitklapmenu achter Projecten en Professionals in de header.
 *
 * De inhoud komt uit /api/nav-menu — dezelfde voorraad-gated hubs als
 * de routes en de sitemap, zodat er nooit een 404 in de hoofdnavigatie
 * belandt. Opgehaald bij de EERSTE keer uitklappen en daarna bewaard in
 * een modulevariabele: één vraag per sessie, nul voor de bezoeker die
 * het menu nooit opent.
 */

// Per taal en editie (Arco of Arco Public, lib/edition) één vraag.
const cache = new Map<string, Promise<NavMenus>>()

function loadNavMenus(locale: string, edition: Edition): Promise<NavMenus> {
  const key = `${edition}:${locale}`
  const hit = cache.get(key)
  if (hit) return hit
  const editionParam = edition === "public" ? "&edition=public" : ""
  const value = fetch(`/api/nav-menu?locale=${encodeURIComponent(locale)}${editionParam}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .catch((err) => {
      // Niet blijven plakken op een mislukte vraag — de volgende keer
      // uitklappen probeert het opnieuw.
      cache.delete(key)
      throw err
    })
  cache.set(key, value)
  return value
}

/**
 * Haalt de menu's op zodra `enabled` voor het eerst waar is.
 *
 * `failed` bestaat omdat een kapot menu erger is dan geen menu: zonder
 * dit signaal houdt het paneel zijn skeleton vast zolang de pagina
 * openstaat. Nu valt de header terug op de twee gewone links die hij
 * vóór dit menu ook was.
 */
export function useNavMenus(locale: string, enabled: boolean, edition: Edition = "arco"): { menus: NavMenus | null; failed: boolean } {
  const [menus, setMenus] = useState<NavMenus | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    setMenus(null)
    setFailed(false)
    loadNavMenus(locale, edition)
      .then((m) => {
        if (!alive) return
        // Lege kolommen = de route's noodantwoord. Even onbruikbaar als
        // een mislukte vraag, dus hetzelfde gedrag.
        const empty = m.projects.columns.length === 0 && m.professionals.columns.length === 0
        if (empty) { setFailed(true); return }
        setMenus(m)
      })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [locale, enabled, edition])
  return { menus, failed }
}

/** Acht rijen per kolom — COLUMN_CAP in nav-menu.ts. Een kolom met minder
 *  rijen wordt aangevuld met onzichtbare, zodat elk paneel even hoog is:
 *  Professionals heeft er hooguit vier per kolom, Projecten acht. */
const ROWS = 8

/** Zoveel kolommen naast elkaar; Producten heeft er zeven (migratie 351).
 *  Meer dan dat: de rest als koppen in de laatste kolom. */
const MAX_COLUMNS = 7

/**
 * Het brede paneel onder de header (desktop): de hele breedte, de kolommen
 * uitgelijnd op .wrap zodat ze onder het logo en de links beginnen.
 *
 * De verticale ruimte staat op een eigen div ín .wrap: .wrap zet zijn
 * padding zelf (ongelaagd) en wint daarmee van elke padding-utility op
 * hetzelfde element — py-7 op .wrap deed niets. Rijafstand als in de
 * footer: 14px, regelhoogte 1.5, 8px ertussen. Tot de vraag binnen is een
 * skelet van dezelfde hoogte, zodat het niet onder de muis vandaan springt.
 */
/**
 * Hoeveel rijen een paneel nodig heeft: de langste getoonde kolom, en
 * zonder verkorte weergave minstens ROWS. Het header geeft het maximum over
 * de drie menu's mee aan elk paneel, zodat Projecten, Professionals en
 * Producten op desktop even hoog zijn.
 */
export function menuRows(menu: NavMenu | null | undefined): number {
  const columns = menu?.columns ?? []
  if (columns.length === 0) return ROWS
  const shown = columns.length > MAX_COLUMNS ? columns.slice(0, MAX_COLUMNS - 1) : columns
  const longest = Math.max(0, ...shown.map((c) => c.links.length))
  return columns.length > MAX_COLUMNS ? longest : Math.max(ROWS, longest)
}

export function MegaMenuPanel({ menu, onNavigate, rows }: { menu: NavMenu | null; onNavigate: () => void; /** Rijen om tot aan te vullen (het maximum van de drie menu's). */ rows?: number }) {
  const columns = menu?.columns ?? []
  const loading = columns.length === 0
  const row = "text-[14px] leading-[1.5] font-normal whitespace-nowrap"
  const eyebrow = "text-[11px] font-medium uppercase tracking-wider text-[#a1a1a0] mb-3"
  // Meer dan zeven kolommen passen niet naast elkaar op een laptop. Dan de
  // eerste zes als volle kolom en de rest als koppen in een zevende.
  const shown = columns.length > MAX_COLUMNS ? columns.slice(0, MAX_COLUMNS - 1) : columns
  const rest = columns.length > MAX_COLUMNS ? columns.slice(MAX_COLUMNS - 1) : []
  const count = shown.length + (rest.length > 0 ? 1 : 0)
  // Elke kolom zo breed als zijn langste rij (minstens 150px), met dezelfde
  // tussenruimte in alle drie de menu's.
  const template = `repeat(${count}, minmax(150px, max-content))`
  // Elke kolom even hoog, en elk paneel even hoog als de andere twee: tot
  // het grootste aantal rijen van de drie menu's.
  const padTo = Math.max(menuRows(menu), rows ?? 0)
  return (
    <div className="bg-white border-b border-border shadow-lg" aria-busy={loading || undefined}>
      <div className="wrap">
        <div className="py-7">
          {loading ? (
            <div className="grid gap-8" style={{ gridTemplateColumns: "repeat(4, minmax(150px, max-content))" }}>
              {[0, 1, 2, 3].map((c) => (
                <div key={c}>
                  <div className="h-[11px] w-20 bg-[#f0efed] mb-3" />
                  <div className="flex flex-col gap-2">
                    {Array.from({ length: Math.max(ROWS, rows ?? 0) }, (_, r) => (
                      <div key={r} className="flex h-[21px] items-center">
                        <div className="h-[11px] w-28 bg-[#f6f5f3]" />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid gap-x-8" style={{ gridTemplateColumns: template }}>
              {shown.map((col) => (
                <div key={col.label}>
                  <p className={eyebrow}>
                    {col.href ? (
                      <Link href={col.href} className="no-underline hover:text-primary transition-colors" onClick={onNavigate}>
                        {col.label}
                      </Link>
                    ) : (
                      col.label
                    )}
                  </p>
                  <ul className="flex flex-col gap-2">
                    {col.links.map((link) => (
                      <li key={link.href} className={row}>
                        <Link href={link.href} className="text-[#1c1c1a] hover:text-primary transition-colors" onClick={onNavigate}>
                          {link.label}
                        </Link>
                      </li>
                    ))}
                    {Array.from({ length: Math.max(0, padTo - col.links.length) }, (_, i) => (
                      <li key={`pad-${i}`} aria-hidden="true" className={`${row} invisible`}>·</li>
                    ))}
                  </ul>
                </div>
              ))}
              {rest.length > 0 && (
                // De overige groepen alleen als kop, onder elkaar: hun
                // groepspagina toont de subgroepen.
                <ul className="flex flex-col gap-3">
                  {rest.map((col) => (
                    <li key={col.label} className={eyebrow.replace(" mb-3", "")}>
                      {col.href ? (
                        <Link href={col.href} className="no-underline hover:text-primary transition-colors" onClick={onNavigate}>
                          {col.label}
                        </Link>
                      ) : (
                        col.label
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {menu && !loading && (
            <div className="mt-6 pt-4 border-t border-border">
              <Link href={menu.allHref} className="text-sm font-medium text-primary hover:underline" onClick={onNavigate}>
                {menu.allLabel} →
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Dezelfde kolommen, maar onder elkaar als secties (mobiel).
 *
 * De links staan ingesprongen onder hun sectiekop: zonder dat verschil
 * is een kolomkop niet van een link te onderscheiden zodra alles in één
 * smalle lijst staat. Raakdoelen op 44px — py-2 gaf er 36 en dat is
 * onder wat een duim betrouwbaar raakt.
 */
export function MegaMenuMobileSections({ menu, onNavigate }: { menu: NavMenu | null; onNavigate: () => void }) {
  if (!menu || menu.columns.length === 0) return null
  return (
    <>
      {menu.columns.map((col) => (
        <div key={col.label}>
          <div className="px-5 pt-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-[#a1a1a0]">
            {col.href ? (
              <Link href={col.href} className="no-underline hover:text-primary transition-colors" onClick={onNavigate}>
                {col.label}
              </Link>
            ) : (
              col.label
            )}
          </div>
          {col.links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex min-h-[44px] items-center pl-8 pr-5 text-sm font-normal text-[#1c1c1a] hover:text-primary transition-colors"
              onClick={onNavigate}
            >
              {link.label}
            </Link>
          ))}
        </div>
      ))}
    </>
  )
}
