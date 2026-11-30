/**
 * Het woord "public" naast het arco-logo: arco public, het merk voor
 * hotels, horeca, winkels, kantoren, wellness en cultuur. De constructie
 * (stokdikte, ringen, overshoot, aanloop naar de o van het logo) staat
 * toegelicht op /admin/brand.
 */
export function PublicWordmark({ height, color, opacity }: { height: number; color: string; /** Doorzichtigheid van het woord als geheel. */ opacity?: number }) {
  // Gedeeld met het logo ernaast: dat krijgt `height` px voor een viewBox
  // van 191, dus 191 en niet 190,2 is hier de deler. De inkt van het logo
  // is 190,2 hoog in een viewBox van 191 — reken je met 190,2, dan staat
  // public 0,63 eenheid lager dan arco. Dat is onder de pixel op elke
  // maat waarop het slot staat, maar het is wel twee schalen in één woord.
  const scale = height / 191
  return (
    <svg
      viewBox="0 0 913.3 339.8"
      // De letters zijn opgebouwd uit overlappende vormen (stok, ring, boog).
      // Een doorschijnende kleur per vorm maakt elke overlap dubbel zo dicht;
      // daarom altijd een volle kleur, en de doorzichtigheid op het geheel.
      style={{ height: 339.8 * scale, display: "block", color, fill: color, opacity }}
      role="img"
      aria-label="public"
    >
      <rect x="21.50" y="78.80" width="45.00" height="261.00" rx="5.19" /><circle cx="116.60" cy="169.90" r="72.60" fill="none" stroke="currentColor" strokeWidth="45.0" />
      <rect x="378.40" y="0.00" width="45.00" height="169.90" rx="5.19" /><circle cx="473.50" cy="169.90" r="72.60" fill="none" stroke="currentColor" strokeWidth="45.0" />
      <rect x="233.20" y="78.80" width="45.00" height="103.10" rx="5.19" /><path d="M233.20,169.90A95.1,95.1 0 0 0 382.67,247.92A5.19,5.19 0 0 0 383.65,240.75L362.34,213.47A5.19,5.19 0 0 0 354.90,212.36A50.1,50.1 0 0 1 278.20,169.90Z" />
      <rect x="590.10" y="0.00" width="45.00" height="262.14" rx="5.19" />
      <rect x="656.60" y="78.80" width="45.00" height="183.34" rx="5.19" /><circle cx="679.10" cy="30.30" r="22.50" />
      <path d="M872.57,91.88A95.1,95.1 0 1 0 872.57,247.92A5.19,5.19 0 0 0 873.55,240.75L852.24,213.47A5.19,5.19 0 0 0 844.80,212.36A50.1,50.1 0 1 1 844.80,127.44A5.19,5.19 0 0 0 852.24,126.33L873.55,99.05A5.19,5.19 0 0 0 872.57,91.88Z" />
    </svg>
  )
}

/** Logo + "public", zoals op de merkpagina. `height` is de hoogte van het logo. */
export function ArcoPublicLockup({ height = 20, logoSrc = "/Arco%20Logo%20Large%20(1).svg", color = "#6b6b68", wordOpacity, logoFilter }: { height?: number; logoSrc?: string; /** Volle kleur van "public"; doorzichtig via wordOpacity. */ color?: string; wordOpacity?: number; /** CSS-filter op het logo, zoals de header die zet (zwart of wit). */ logoFilter?: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "flex-start" }} aria-label="arco public" role="img">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoSrc} alt="" style={{ height, display: "block", marginTop: (74.8 / 191) * height, filter: logoFilter, transition: "filter 0.15s" }} />
      <PublicWordmark height={height} color={color} opacity={wordOpacity} />
    </span>
  )
}
