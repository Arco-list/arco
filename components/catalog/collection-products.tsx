"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { ChevronRight } from "lucide-react"

import { ProductImage } from "@/components/catalog/product-image"

/**
 * De producten op de collectiepagina: hetzelfde raster als de foto's op
 * collection edit (.collection-product-grid), één rij en daarna "Meer
 * producten" in de stijl van "Meer merken". Hoeveel er op een rij passen
 * hangt van de breedte af; dat lezen we uit het raster zelf. Tot die
 * meting tonen we er 4, een rij op een desktop.
 *
 * De hele tegel linkt naar het product bij het merk; geen apart icoon.
 */

export type CollectionProductTile = {
  id: string; name: string; url: string | null; imageUrl: string | null; category: string | null
  /** Prijsindicatie bij het merk (alleen euro's, vers): "vanaf € 2.400". */
  price?: { amount: number; from: boolean; observedAt: string } | null
}

/** "€ 2.400" of "vanaf € 2.400"; centen alleen als het bedrag die heeft. */
function priceText(price: NonNullable<CollectionProductTile["price"]>, nl: boolean): string {
  const amount = new Intl.NumberFormat(nl ? "nl-NL" : "en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: price.amount % 1 ? 2 : 0 }).format(price.amount)
  return price.from ? `${nl ? "vanaf" : "from"} ${amount}` : amount
}

export function CollectionProducts({ products, brandName, locale }: { products: CollectionProductTile[]; brandName: string; locale: string }) {
  const grid = useRef<HTMLDivElement | null>(null)
  const [perRow, setPerRow] = useState(4)
  const [expanded, setExpanded] = useState(false)
  const nl = locale === "nl"

  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const measure = () => {
      const cols = getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length
      if (cols > 0) setPerRow(cols)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const clamped = !expanded && products.length > perRow
  const visible = clamped ? products.slice(0, perRow) : products

  return (
    <>
      <div ref={grid} className="collection-product-grid">
        {visible.map((p) => {
          const inner = (
            <>
              <div style={{ aspectRatio: "4 / 3", background: "var(--arco-surface)", borderRadius: 4, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {p.imageUrl && <ProductImage url={p.imageUrl} alt={p.name} />}
              </div>
              <h3 className="discover-card-title" style={{ marginTop: 12 }}>{p.name}</h3>
              {/* Soort · prijsindicatie; de herkomst van de prijs bij hover. */}
              {(p.category || p.price) && (
                <p className="discover-card-sub">
                  {p.category}
                  {p.category && p.price && " · "}
                  {p.price && (
                    <span
                      style={{ fontVariantNumeric: "tabular-nums" }}
                      title={nl
                        ? `Prijs bij ${brandName}, ${new Date(p.price.observedAt).toLocaleDateString("nl-NL", { month: "long", year: "numeric" })}`
                        : `Price at ${brandName}, ${new Date(p.price.observedAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}`}
                    >
                      {priceText(p.price, nl)}
                    </span>
                  )}
                </p>
              )}
            </>
          )
          return p.url
            ? <a key={p.id} href={p.url} target="_blank" rel="noopener noreferrer" className="discover-card" style={{ display: "block", textDecoration: "none", color: "inherit" }} aria-label={`${p.name} — ${brandName}`}>{inner}</a>
            : <div key={p.id}>{inner}</div>
        })}
      </div>
      {products.length > perRow && (
        <div className="show-more-container">
          <button type="button" className="btn-tertiary" onClick={() => setExpanded((v) => !v)}>
            {expanded ? (nl ? "Minder producten" : "Fewer products") : (nl ? "Meer producten" : "More products")}
            <ChevronRight size={16} style={expanded ? { transform: "rotate(180deg)" } : undefined} />
          </button>
        </div>
      )}
    </>
  )
}
