"use client"

import { useEffect, useState } from "react"

/**
 * Productfoto in een vak (collectie-edit en collectiepagina). Studio-
 * beelden van merken hebben vaak een brede lege rand rond het meubel
 * (doorzichtig of wit), waardoor het product klein in het vak staat. We
 * meten in de browser waar het product in de foto staat en tonen alleen
 * dat stuk, met een vaste marge van 6% in het vak. Lukt meten niet (geen
 * CORS, nog niet geladen), dan de foto zoals hij is.
 *
 * Een foto met een eigen achtergrond (een studiowand, een sfeerbeeld:
 * de inhoud beslaat vrijwel de hele foto) hoort niet in het kader — dat
 * wordt een foto-in-een-foto. Die vult het vak, zonder marge.
 */
type Fit = { src: string | null; full: boolean }
const cache = new Map<string, Fit>()

function useTrimmed(url: string | null): Fit {
  const [fit, setFit] = useState<Fit>(url ? cache.get(url) ?? { src: null, full: false } : { src: null, full: false })
  useEffect(() => {
    if (!url) { setFit({ src: null, full: false }); return }
    if (cache.has(url)) { setFit(cache.get(url)!); return }
    const done = (f: Fit) => { cache.set(url, f); if (alive) setFit(f) }
    let alive = true
    const img = new window.Image()
    img.crossOrigin = "anonymous"
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight
        if (!w || !h) throw new Error("no size")
        // Meten op een verkleinde kopie; uitsnijden op het origineel.
        const scale = Math.min(1, 400 / Math.max(w, h))
        const sw = Math.max(1, Math.round(w * scale)), sh = Math.max(1, Math.round(h * scale))
        const probe = document.createElement("canvas")
        probe.width = sw; probe.height = sh
        const pctx = probe.getContext("2d", { willReadFrequently: true })!
        pctx.drawImage(img, 0, 0, sw, sh)
        const data = pctx.getImageData(0, 0, sw, sh).data
        // De achtergrond uit de vier hoeken: zijn die gelijk, dan is het een
        // effen studio-achtergrond (wit, of lichtgrijs zoals bij Nohrd:
        // 246/245/242) en is alles in die kleur rand. Anders: (bijna) wit.
        const at = (x: number, y: number) => { const i = (y * sw + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]] }
        const corners = [at(0, 0), at(sw - 1, 0), at(0, sh - 1), at(sw - 1, sh - 1)]
        const opaque = corners.filter((c) => c[3] >= 16)
        const uniform = opaque.length === 4 && [0, 1, 2].every((k) => Math.max(...opaque.map((c) => c[k])) - Math.min(...opaque.map((c) => c[k])) <= 14)
        const bg = uniform ? [0, 1, 2].map((k) => opaque.reduce((n, c) => n + c[k], 0) / 4) : null
        // Een effen achtergrond telt alleen als die licht is (een studiowand,
        // geen donkere sfeerfoto met een egale hoek).
        const lightBg = bg && bg.every((v) => v > 200) ? bg : null
        let x0 = sw, y0 = sh, x1 = -1, y1 = -1
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const i = (y * sw + x) * 4
            const a = data[i + 3]
            // Inhoud: niet doorzichtig, en niet de achtergrondkleur (of bijna wit).
            const blank = a < 16
              || (data[i] > 242 && data[i + 1] > 242 && data[i + 2] > 242)
              || (lightBg !== null && Math.abs(data[i] - lightBg[0]) <= 14 && Math.abs(data[i + 1] - lightBg[1]) <= 14 && Math.abs(data[i + 2] - lightBg[2]) <= 14)
            if (!blank) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
          }
        }
        if (x1 < 0) throw new Error("empty")
        const bx = x0 / scale, by = y0 / scale, bw = (x1 - x0 + 1) / scale, bh = (y1 - y0 + 1) / scale
        // Vrijwel vol: een eigen achtergrond, dus het vak vullen.
        if (bw * bh > 0.85 * w * h) { done({ src: null, full: true }); return }
        // Uitsnijden (hooguit 1200px, ruim genoeg voor een kaart) en de
        // achtergrond doorzichtig maken: vanaf de randen elke aaneengesloten
        // pixel in de achtergrondkleur. Zonder dit blijft een lichtgrijze
        // studio-achtergrond (mdf italia: #EAEAEA) als vlak staan binnen het
        // kader van het product, boven de lage delen van een bank.
        const k = Math.min(1, 1200 / Math.max(bw, bh))
        const out = document.createElement("canvas")
        out.width = Math.max(1, Math.round(bw * k)); out.height = Math.max(1, Math.round(bh * k))
        const octx = out.getContext("2d", { willReadFrequently: true })!
        octx.drawImage(img, bx, by, bw, bh, 0, 0, out.width, out.height)
        const bgc = lightBg ?? [255, 255, 255]
        const ow = out.width, oh = out.height
        const pix = octx.getImageData(0, 0, ow, oh)
        const d = pix.data
        const near = (i: number) => d[i + 3] < 16 || (Math.abs(d[i] - bgc[0]) <= 16 && Math.abs(d[i + 1] - bgc[1]) <= 16 && Math.abs(d[i + 2] - bgc[2]) <= 16)
        const seen = new Uint8Array(ow * oh)
        const stack: number[] = []
        for (let x = 0; x < ow; x++) { stack.push(x, (oh - 1) * ow + x) }
        for (let y = 0; y < oh; y++) { stack.push(y * ow, y * ow + ow - 1) }
        while (stack.length) {
          const p = stack.pop()!
          if (seen[p]) continue
          seen[p] = 1
          if (!near(p * 4)) continue
          d[p * 4 + 3] = 0
          const x = p % ow, y = (p - x) / ow
          if (x > 0) stack.push(p - 1)
          if (x < ow - 1) stack.push(p + 1)
          if (y > 0) stack.push(p - ow)
          if (y < oh - 1) stack.push(p + ow)
        }
        octx.putImageData(pix, 0, 0)
        done({ src: out.toDataURL("image/png"), full: false })
      } catch {
        done({ src: null, full: false })
      }
    }
    img.onerror = () => done({ src: null, full: false })
    img.src = url
    return () => { alive = false }
  }, [url])
  return fit
}

export function ProductImage({ url, alt, padding = "6%" }: { url: string; alt: string; padding?: string }) {
  const fit = useTrimmed(url)
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={fit.src ?? url}
      alt={alt}
      loading="lazy"
      decoding="async"
      style={fit.full
        ? { width: "100%", height: "100%", objectFit: "cover", display: "block" }
        : { width: "100%", height: "100%", objectFit: "contain", padding, boxSizing: "border-box", mixBlendMode: "multiply" }}
    />
  )
}
