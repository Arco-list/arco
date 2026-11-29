"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/**
 * De foto's van een collectie: het raster (2 kolommen op mobiel, zoals de
 * projectpagina) en dezelfde lightbox als de fotorondleiding van een
 * project (.lightbox in globals.css). Een klik op een foto opent hem daar;
 * "Foto's bekijken" op de hero (HeroPhotosButton) stuurt hetzelfde
 * signaal als op een project ("arco:open-photo-tour") en opent de eerste.
 */
export type GalleryPhoto = { id: string; url: string; alt: string | null }

export function CollectionGallery({ photos, fallbackAlt }: { photos: GalleryPhoto[]; fallbackAlt: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const touchX = useRef<number | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const next = useCallback(() => setOpen((i) => (i === null ? i : (i + 1) % photos.length)), [photos.length])
  const prev = useCallback(() => setOpen((i) => (i === null ? i : (i - 1 + photos.length) % photos.length)), [photos.length])

  useEffect(() => {
    const show = () => { if (photos.length > 0) setOpen(0) }
    window.addEventListener("arco:open-photo-tour", show)
    return () => window.removeEventListener("arco:open-photo-tour", show)
  }, [photos.length])

  // Toetsen en geen scrollende pagina achter de lightbox.
  useEffect(() => {
    if (open === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null)
      else if (e.key === "ArrowRight") next()
      else if (e.key === "ArrowLeft") prev()
    }
    window.addEventListener("keydown", onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    boxRef.current?.focus()
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow }
  }, [open, next, prev])

  const current = open !== null ? photos[open] : null

  return (
    <>
      <div className="product-gallery">
        {photos.map((p, i) => (
          <button key={p.id} type="button" className="product-gallery-item" onClick={() => setOpen(i)} style={{ display: "block", width: "100%", padding: 0, border: 0, background: "none", cursor: "zoom-in" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={p.alt ?? fallbackAlt} className="product-gallery-img" loading={i === 0 ? "eager" : "lazy"} />
          </button>
        ))}
      </div>

      {current && (
        <div ref={boxRef} className="lightbox" onClick={() => setOpen(null)} tabIndex={0}>
          <div
            className="lightbox-content"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null }}
            onTouchEnd={(e) => {
              const start = touchX.current
              const end = e.changedTouches[0]?.clientX
              touchX.current = null
              if (start == null || end == null || Math.abs(end - start) < 40) return
              if (end < start) next(); else prev()
            }}
          >
            <button className="lightbox-close" onClick={() => setOpen(null)} aria-label="Close">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6L18 18" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            {photos.length > 1 && (
              <>
                <button className="lightbox-prev" onClick={prev} aria-label="Previous image">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M15 18L9 12L15 6" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                <button className="lightbox-next" onClick={next} aria-label="Next image">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M9 18L15 12L9 6" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </>
            )}
            <div className="lightbox-image-container">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={current.url} alt={current.alt ?? fallbackAlt} className="lightbox-image" />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
