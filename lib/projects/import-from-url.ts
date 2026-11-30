import "server-only"

import { createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { JSDOM } from "jsdom"
import { logger } from "@/lib/logger"
import Anthropic from "@anthropic-ai/sdk"
import { Firecrawl } from "@mendable/firecrawl-js"
import { SPACE_SLUGS, type SpaceSlug } from "@/lib/spaces"
import { spaceLabelSingular } from "@/lib/type-labels"
import { PUBLIC_TYPES, PUBLIC_TYPE_SLUGS, RESIDENTIAL_TYPE_SLUGS, type ProjectSector } from "@/lib/sector"

/**
 * Een project importeren vanaf een pagina van de site van een bedrijf:
 * ophalen (Firecrawl, anders een gewone fetch), lezen met Claude (EN + NL),
 * als concept ("In progress") opslaan met foto's en ruimtetags, en het
 * bedrijf als eigenaar koppelen.
 *
 * Zonder sessie: de import-knop (app/new-project/import/actions.ts) doet
 * eerst de inlog-, limiet- en domeincontrole en roept dan dit aan; de
 * projecten-inventarisatie (lib/company-projects/pipeline) roept het
 * vanaf de cron aan met de service-rol. Niet exporteren uit een
 * "use server"-bestand: dan wordt het een publiek aanroepbare actie.
 */

export const LOCALE_NAMES: Record<string, string> = { nl: "Dutch", en: "English", de: "German", fr: "French" }

export type ScrapeResult =
  | { projectId: string; title: string }
  /** `code` lets the screen say it in the reader's own language; the
   *  string is the fallback for callers that do not know the code. */
  | { error: string; code?: "blocked" }

interface ExtractedProject {
  /** Primary title — same string as title_en, kept for callers that
   *  pre-date bilingual extraction. New callers should use title_en
   *  / title_nl directly. */
  title: string
  description: string | null
  title_en: string
  title_nl: string
  description_en: string | null
  description_nl: string | null
  /** Long "Read more" body (seo_body) — generated at import so new
   *  projects are born with their expanded text. */
  body_en: string | null
  body_nl: string | null
  building_year: number | null
  scope: string | null
  location: string | null
  building_type: string | null
  /** Wonen of public (arco public); afwezig als Claude de pagina niet las. */
  sector?: ProjectSector
  style: string | null
  is_relevant_project: boolean
  /** Ruimteproject: de ruimte (spaces.slug) waar deze pagina over gaat,
   *  gekozen uit de ruimtes van het bedrijf. Alleen gevuld wanneer de
   *  import met een SpaceBrief draaide. */
  primary_space?: string | null
  /** De fotograaf die de pagina noemt ("Fotografie: …"); null als er geen staat. */
  photographer?: { name: string; website: string | null } | null
  /** Public: de naam van de plek zelf (het hotel, restaurant; migratie 390). */
  venue_name?: string | null
}

/** Wat de extractie weet wanneer de importeur ruimteprojecten publiceert
 *  (keukenbouwer, tuinontwerper): welke ruimtes het bedrijf maakt. Dan
 *  gaat de tekst over die ruimte en niet over het huis eromheen. */
type SpaceBrief = { spaces: Array<{ slug: string; label: string }> }

/** Strip common suffixes from page titles: location, company name, separators */
function cleanPageTitle(raw: string): string {
  // Split on common separators and take the first segment (the project name)
  const separators = [' - ', ' | ', ' — ', ' – ', ' :: ', ' // ']
  let title = raw
  for (const sep of separators) {
    if (title.includes(sep)) {
      title = title.split(sep)[0]
      break
    }
  }
  return title.trim().slice(0, 120) || "Untitled Project"
}

/**
 * Try to discover project images via CMS-specific API patterns.
 * Works for DNN (DotNetNuke) sites like mecanoo.nl where images are loaded via AJAX.
 */
async function tryDiscoverCmsImages(html: string, pageUrl: string): Promise<string[]> {
  const results: string[] = []
  const base = new URL(pageUrl)

  // DNN ProjectImagesService pattern: new ProjectImagesService($, {...}, moduleId, projectId)
  const dnnMatch = html.match(/new\s+ProjectImagesService\s*\(\s*\$\s*,\s*\{[^}]*\}\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/)
  if (dnnMatch) {
    const moduleId = dnnMatch[1]
    const projectId = dnnMatch[2]
    // DNN WebAPI endpoint pattern
    const apiPaths = [
      `/DesktopModules/MVC/Mecanoo.Projects/API/ProjectImage/List?projectId=${projectId}`,
      `/API/Mecanoo.Projects/ProjectImage/List?projectId=${projectId}`,
      `/DesktopModules/Mecanoo.Projects/API/ProjectImage/List?projectId=${projectId}`,
    ]
    for (const apiPath of apiPaths) {
      try {
        const apiUrl = `${base.origin}${apiPath}`
        const res = await fetch(apiUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; ArcoBot/1.0)",
            "ModuleId": moduleId,
            "TabId": "0",
            "Accept": "application/json",
          },
          signal: AbortSignal.timeout(8000),
        })
        if (!res.ok) continue
        const data = await res.json()
        const items = Array.isArray(data) ? data : data?.Results ?? data?.data ?? []
        for (const item of items) {
          const link = item.Link ?? item.FileName ?? item.ImageUrl ?? item.Url ?? item.src ?? ""
          if (link && /\.(jpe?g|png|webp)/i.test(link)) {
            try {
              // Build full URL from the image path pattern found in the page
              const imgPath = link.startsWith("/") ? link : `/Portals/_default/Mecanoo/PRProjects/${projectId}/${link}`
              results.push(new URL(imgPath, base.origin).toString())
            } catch {}
          }
        }
        if (results.length > 0) break
      } catch { continue }
    }
  }

  // Also try: find the project image base path and enumerate from page content
  if (results.length === 0) {
    const basePathMatch = html.match(/['"]([^'"]*\/PRProjects\/\d+\/)['"]/i)
      || html.match(/['"]([^'"]*\/Portals\/[^'"]*\/PRProjects\/\d+\/)['"]/i)
    if (basePathMatch) {
      const basePath = basePathMatch[1]
      // Find all image filenames referenced for this path
      const escapedPath = basePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      const fileRegex = new RegExp(`${escapedPath}([\\w\\-]+\\.(?:jpe?g|png|webp))`, "gi")
      let match
      while ((match = fileRegex.exec(html)) !== null) {
        try {
          results.push(new URL(basePath + match[1], base.origin).toString())
        } catch {}
      }
    }
  }

  return results
}

// ─── Firecrawl helpers ────────────────────────────────────────────────────────

/** Decode HTML entities and clean up image URLs */
/**
 * Share buttons, not photographs.
 *
 * Every project page carries a row of them, they sit in <img> tags like
 * anything else, and none of the existing filters catch them: the files
 * are called facebook.png, not icon.png. Four of them landed in a
 * twenty-nine-photo import of a water tower.
 *
 * MATCHED ON WHOLE SEGMENTS, never substrings. "Social housing" is a
 * building type and /media/social-housing-amsterdam.jpg is somebody's
 * project; a folder named exactly `social` is furniture. Same for the
 * filename: `facebook.png` is a button, `facebook-hq-rotterdam.jpg` is
 * a photograph of a building.
 */
const SOCIAL_DIRS = new Set([
  "sharebuttons", "share-buttons", "shareicons", "share-icons",
  "social", "socials", "social-icons", "socialmedia", "social-media",
  "share",
])
const SOCIAL_NAMES = new Set([
  "facebook", "twitter", "x", "instagram", "linkedin", "pinterest",
  "pinterest2", "whatsapp", "youtube", "tiktok", "mail", "email",
  "share", "vimeo", "behance",
])

function isSocialButton(url: string): boolean {
  try {
    const segments = new URL(url).pathname.toLowerCase().split("/").filter(Boolean)
    const file = segments.pop() ?? ""
    if (segments.some((seg) => SOCIAL_DIRS.has(seg))) return true
    const stem = file.replace(/\.[a-z0-9]+$/i, "")
    return SOCIAL_NAMES.has(stem)
  } catch {
    return false
  }
}

function cleanImageSrc(src: string): string {
  // Decode HTML entities
  let cleaned = src
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim()
  // Strip surrounding quotes
  cleaned = cleaned.replace(/^["']|["']$/g, "")

  // A bare Wix media id is not a path on the site that shows it.
  //
  // Wix embeds its gallery as JSON in the page — `"mediaUrl":
  // "8bb438_…~mv2_d_3000_1941_s_2.jpg"` — a media id with no host and
  // no directory. Resolving that against the page URL invents
  // `stats.nl/projecten/8bb438_….jpg`, which 404s, and the photo is
  // stored as a link that never worked. The file itself lives on the
  // Wix CDN and answers there at full size: 3000x1941.
  //
  // Keyed on `~mv2`, Wix's own marker, and only for a name with no
  // slash in it — a real relative path is left alone.
  if (!cleaned.includes("/") && /~mv2/.test(cleaned)) {
    cleaned = `https://static.wixstatic.com/media/${cleaned}`
  }
  // Dig a URL out of something wrapped around it — `url(https://…)`,
  // a stray attribute, malformed markup.
  //
  // ONLY WHEN IT IS ACTUALLY WRAPPED. The pattern stops at the first
  // image extension it meets, which is a truncation as soon as the real
  // address continues past one. zecc.nl serves
  // `…/12Zecc_….JPG.img?size=projectimage-100-no-text`, and this
  // "repair" handed back `…/12Zecc_….JPG` — a URL the server answers
  // with 406, "Requested filename has wrong format". Twenty-one photos
  // imported as links that were broken the moment they were written.
  //
  // A match starting at index 0 is not an embedded URL, it is this one
  // with its tail cut off. Leave those alone.
  const embeddedMatch = cleaned.match(/(https?:\/\/[^\s"']+\.(?:jpe?g|png|webp)(?:\?[^\s"']*)?)/i)
  if (embeddedMatch && embeddedMatch.index !== 0 && embeddedMatch[1] !== cleaned) {
    cleaned = embeddedMatch[1]
  }
  return cleaned
}

/** Try to upgrade an image URL to its full-resolution variant */
function upgradeToFullRes(url: string): string {
  let upgraded = url

  // Next.js / Vercel image proxies: /_next/image?url=<encoded>&w=3840&q=100
  // Unwrap to the inner URL, which is the original source and typically full-res.
  try {
    const parsed = new URL(upgraded)
    const isProxy = /\/_next\/image\b|\/_vercel\/image\b/i.test(parsed.pathname)
    if (isProxy) {
      const inner = parsed.searchParams.get("url")
      if (inner) {
        // `inner` is already decoded by URLSearchParams; recurse to strip any
        // WxH suffix the original may still carry.
        return upgradeToFullRes(inner)
      }
    }
  } catch { /* fall through */ }

  // Path-segment size markers. Firecrawl's markdown output only carries
  // the `src` attribute (never the srcset largest), so when a CMS puts
  // the low-res variant in src we need to upgrade here at intake — the
  // downstream dedup only helps when the high-res URL *also* exists in
  // the extracted list, which isn't guaranteed.
  //
  //   i29.nl — /_headerSmall|Medium|Large/ → /_headerExtraLarge/
  //   generic — /thumbs?|small|medium|large/ → /large/
  upgraded = upgraded.replace(/\/_header(?:Small|Medium|Large)\//, "/_headerExtraLarge/")

  // Showit zet de breedte als KAAL GETAL in het pad:
  //   static.showit.co/400/<hash>/<account>/<bestand>.jpg
  //
  // De pagina draagt geen srcset — nul, op de hele pagina — en rendert
  // desktop én mobiel in dezelfde HTML, dus er staan vijf maten door
  // elkaar (200/400/800/1200/1600). Wat je importeert is de maat die
  // die plek in de lay-out toevallig nodig had; elkespeck.nl leverde zo
  // negen foto's op 400px.
  //
  // Geen van de regels hierboven raakt een getal als padsegment, dus
  // Showit viel overal doorheen.
  //
  // 3200 is het plafond: meer vragen geeft gewoon het origineel terug
  // (getest — /4000 levert exact dezelfde bytes als /3200), en een
  // kleiner origineel levert zijn eigen maat zonder fout. Vier foto's
  // nagemeten: 400→3200, en een logo met een kleiner origineel kwam
  // netjes op 2560 uit in plaats van te breken.
  upgraded = upgraded.replace(
    /(\/\/static\.showit\.co)\/\d+\//,
    "$1/3200/",
  )

  // Wix keeps its resize in the PATH, so the query-param rules below
  // never see it: /media/<id>/v1/fill/w_25,h_25,…/file.png is a 25px
  // crop of an image that is served whole at /media/<id>.
  upgraded = upgraded.replace(
    /(\/\/static\.wixstatic\.com\/media\/[^/]+)\/v1\/[^?]*/,
    "$1",
  )
  // WordPress: remove -WxH suffix before extension (e.g. image-1024x768.jpg → image.jpg)
  upgraded = upgraded.replace(/-\d+x\d+(\.\w+)(?:\?|$)/, "$1")
  // Query-based resizing: drop the params that ASK FOR A SMALLER IMAGE,
  // so the server falls back to the original.
  //
  // `size` is the exception, because it is used for two different
  // things. `?size=800` is a width and dropping it helps. `?size=hero`
  // names a preset the CMS defined, and dropping that does not mean
  // "full resolution" — it means "whatever the default is", which is
  // usually the smallest thing on the shelf.
  //
  // zecc.nl proved the difference: `?size=projectimage-100-no-text`
  // serves 1919x1280 at 574 kB, and the same URL without it serves
  // 100x67 at 2.4 kB. Thirty photos came in as page furniture because
  // of this one delete.
  //
  // So a named preset is left where it is. A number is still dropped —
  // that reading was right, it was only ever the name that was wrong.
  const isDimension = (v: string) => /^\d+(x\d+)?$/.test(v.trim())
  try {
    const parsed = new URL(upgraded)
    for (const param of ["w", "h", "width", "height", "resize", "fit", "quality", "q"]) {
      parsed.searchParams.delete(param)
    }
    const size = parsed.searchParams.get("size")
    if (size !== null && isDimension(size)) parsed.searchParams.delete("size")
    upgraded = parsed.toString()
  } catch { /* keep original */ }
  return upgraded
}

/**
 * Extract a normalization key + size rank from a URL so we can collapse
 * multiple resolutions of the same image down to the largest variant.
 * Handles common CMS patterns: i29-style `/_headerSmall|Medium|Large|ExtraLarge/`
 * path segments, WordPress `-scaled`, and generic `/thumb|small|medium|large/`
 * segments. Unknown URLs get a neutral rank so they pass through unchanged.
 */
function imageSizeKey(url: string): { key: string; rank: number } {
  let rank = 50
  const markers: Array<[RegExp, number]> = [
    [/_headerExtraLarge\b/i, 100],
    [/_headerLarge\b/i, 80],
    [/_headerMedium\b/i, 60],
    [/_headerSmall\b/i, 40],
    [/-scaled(?=\.\w+)/i, 95],
    [/\/(?:original|full|source)\//i, 95],
    [/\/large\//i, 80],
    [/\/medium\//i, 60],
    [/\/small\//i, 40],
    [/\/thumbs?\//i, 20],
  ]
  for (const [re, r] of markers) {
    if (re.test(url)) { rank = r; break }
  }

  /**
   * Een breedte als kaal padsegment — /400/, /1200/ — zoals Showit het
   * doet. De markers hierboven kennen alleen NAMEN (thumb, small,
   * large), dus zo'n getal kreeg de neutrale rang en bleef in de
   * sleutel staan. Daardoor waren /400/<hash>/foto.jpg en
   * /1200/<hash>/foto.jpg twee verschillende foto's voor de dedupe en
   * werd er niet gekozen.
   *
   * Streng afgebakend, want een getal in een pad is lang niet altijd
   * een maat:
   *   • 3 of 4 cijfers — /05/ (maand) valt af, /286815/ (account-id) ook
   *   • geen jaartal — WordPress bewaart uploads onder /2024/05/, en
   *     die samenvouwen zou foto's uit verschillende maanden met
   *     dezelfde bestandsnaam op één hoop gooien
   *
   * Blijft over: een bedoelde breedte. Die wordt de rang, zodat de
   * grootste variant wint, en verdwijnt uit de sleutel zodat de
   * varianten elkaar überhaupt vinden.
   */
  const sizeSegment = url.match(/\/(\d{3,4})\//)
  const asWidth = sizeSegment ? Number(sizeSegment[1]) : null
  const isWidth = asWidth !== null && asWidth >= 100 && !(asWidth >= 1900 && asWidth <= 2100)
  if (isWidth) rank = asWidth as number

  const key = url
    .replace(/_header(?:Small|Medium|Large|ExtraLarge)/gi, "")
    .replace(/\/(?:thumbs?|small|medium|large|original|full|source)\//gi, "/")
    .replace(/-scaled(\.\w+)/gi, "$1")
    .replace(/-\d+x\d+(\.\w+)/gi, "$1")
    .replace(isWidth ? /\/(\d{3,4})\// : /(?!)/, "/")
    .toLowerCase()
  return { key, rank }
}

/** Collapse multi-resolution variants of the same image, keeping the largest. */
function dedupKeepLargest(urls: string[]): string[] {
  const best = new Map<string, { url: string; rank: number }>()
  for (const url of urls) {
    const { key, rank } = imageSizeKey(url)
    const existing = best.get(key)
    if (!existing || rank > existing.rank) best.set(key, { url, rank })
  }
  const kept = new Set([...best.values()].map((v) => v.url))
  return urls.filter((u) => kept.has(u))
}

function extractImagesFromMarkdown(markdown: string, baseUrl: string, ogImage?: string): string[] {
  const seen = new Set<string>()
  const results: string[] = []

  const add = (rawSrc: string) => {
    try {
      const src = cleanImageSrc(rawSrc)
      const abs = new URL(src, baseUrl).toString()
      // Try full-res variant
      const fullRes = upgradeToFullRes(abs)
      const key = fullRes || abs
      if (seen.has(key)) return
      if (/\.(svg|ico|gif)(\?|$)/i.test(key)) return
      if (/logo|icon|avatar|favicon|sprite|placeholder/i.test(key)) return
      if (isSocialButton(key)) return
      // Elementor caches hashed low-res thumbnails under elementor/thumbs/
      // — always a dupe of an uploads/<file>.jpg that we can't reconstruct.
      if (/\/elementor\/thumbs\//i.test(key)) return
      // Site-wide og:image defaults (shared across every page on a site).
      // We'd otherwise store the site's generic social-share image as the
      // project's primary photo. Two common signatures:
      //   • assets live under a theme directory (WordPress convention)
      //   • filename matches the facebook-og / default-og pattern
      if (/\/(?:themes|theme|assets\/img)\/.*\b(?:facebook-og|default-og|share-og|og-image|og-default|social-share)\b/i.test(key)) return
      if (/\/(?:facebook-og|default-og|share-og|og-default|social-share)[\w-]*\.(?:jpe?g|png|webp)(?:\?|$)/i.test(key)) return
      seen.add(key)
      results.push(key)
    } catch { /* ignore invalid URLs */ }
  }

  // og:image first (from Firecrawl metadata)
  if (ogImage) add(ogImage)

  // Extract all markdown image URLs: ![...](url)
  const imgRegex = /!\[[^\]]*\]\(([^)]+)\)/g
  let match
  while ((match = imgRegex.exec(markdown)) !== null) {
    add(match[1])
  }

  return results.slice(0, 30)
}

/**
 * Extract images from raw HTML string — catches lazy-loaded images, srcset, data-src,
 * WordPress galleries, and other patterns missed by markdown extraction.
 */
/**
 * One photograph as this page offers it: the best variant found, plus
 * the address the page itself keeps for it.
 *
 * The identity matters OUTSIDE this function too. Firecrawl's markdown
 * flattens a <picture> to its <img src> — the small compatibility copy
 * — so the markdown pass and this one describe the same photograph with
 * two different URLs. Without the identity travelling alongside, the
 * import can only compare strings, and the big version arrives as a
 * SECOND photo rather than as a better one.
 */
type ExtractedImage = { url: string; identity: string }

/**
 * Fold what the HTML says into a list the markdown (or the DOM walker)
 * built first — REPLACING, not only appending.
 *
 * Both of those front-runners see a <picture> as its <img src>: the
 * small compatibility copy. Reading the HTML finds the same photograph
 * at full width under a different URL, and a string comparison can only
 * conclude "new photo". That left the small version in its place, the
 * big one appended as a duplicate, and the two of them eating the
 * 30-image budget between them — measured on paulderuiter.nl as 24
 * photos at 800px beside 5 at 3000px, several the same picture twice.
 *
 * The page's own <img src> is what ties the two together, so an HTML
 * image whose identity is already in the list takes that slot: the
 * order the first pass chose, at the resolution the HTML found.
 *
 * dedupKeepLargest cannot do this job. It groups by URL shape — the
 * WordPress -1024x768 suffix, /thumbs/, _headerLarge — and a CDN that
 * gives every variant its own content hash produces keys that never
 * meet.
 */
function mergeImagesByIdentity(into: string[], html: string, baseUrl: string): void {
  for (const img of extractImagesWithIdentity(html, baseUrl)) {
    const at = into.findIndex((u) => u === img.identity || u === img.url)
    if (at === -1) into.push(img.url)
    else if (into[at] !== img.url) into[at] = img.url
  }
}

function extractImagesWithIdentity(html: string, baseUrl: string): ExtractedImage[] {
  const seen = new Set<string>()
  const results: ExtractedImage[] = []

  /**
   * @param identity  A second URL naming the same photograph, when the
   *   one being imported is not the one to recognise it by. A page can
   *   show the same picture twice — once in the gallery, once in some
   *   smaller strip — and offer a different largest variant in each
   *   place. The two would import as two photos. The fallback <img> is
   *   the same in both, because it is the address the site itself keeps
   *   for that picture, so that is what gets remembered.
   */
  const add = (rawSrc: string, identity?: string) => {
    try {
      const src = cleanImageSrc(rawSrc)
      const abs = new URL(src, baseUrl).toString()
      const fullRes = upgradeToFullRes(abs)
      const key = fullRes || abs

      let idKey = key
      if (identity) {
        try {
          const idAbs = new URL(cleanImageSrc(identity), baseUrl).toString()
          idKey = upgradeToFullRes(idAbs) || idAbs
        } catch {}
      }

      if (seen.has(key) || seen.has(idKey)) return
      if (/\.(svg|ico|gif)(\?|$)/i.test(key)) return
      if (/logo|icon|avatar|favicon|sprite|placeholder|gravatar/i.test(key)) return
      if (isSocialButton(key)) return
      if (/\/elementor\/thumbs\//i.test(key)) return
      if (/data:image/i.test(key)) return
      seen.add(key)
      // Both addresses are this one photograph, so either one turning
      // up again — in any shape, from any part of the page — is a
      // repeat and not a second picture.
      seen.add(idKey)
      results.push({ url: key, identity: idKey })
    } catch {}
  }

  /** Every candidate in a srcset, widest first. */
  const srcsetCandidates = (tag: string): { url: string; width: number }[] => {
    const m = tag.match(/srcset=["']([^"']+)["']/i)
    if (!m?.[1]) return []
    return m[1]
      .split(",")
      .map((entry) => entry.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map((parts) => ({
        url: parts[0],
        width: parseInt(parts[1]?.replace(/[wx]$/, "") ?? "0") || 0,
      }))
      .sort((a, b) => b.width - a.width)
  }

  /**
   * <picture> first, and this is where the resolution was being lost.
   *
   * A modern page offers WebP through <source> and keeps a JPEG in the
   * <img> as the fallback for browsers that cannot read it. The
   * fallback is deliberately small — it is the compatibility copy, not
   * the good one — and reading only <img> tags meant taking exactly
   * that.
   *
   * Measured on paulderuiter.nl: the <img> offered 800w and the
   * <source> beside it offered 1350, 1900, 2450 and 3000w of the same
   * photograph. Every project imported from a site built this way came
   * in at a quarter of the width available, and then read as "low
   * resolution images" on review.
   *
   * So a <picture> is judged as a whole: every candidate from every
   * <source> and from the <img>, widest wins. The block is then
   * removed from the HTML the <img> loop below sees, otherwise that
   * loop would add the small fallback again as a second photo.
   */
  let remaining = html
  const pictureRegex = /<picture[^>]*>([\s\S]*?)<\/picture>/gi
  const handled: string[] = []
  let pictureMatch
  while ((pictureMatch = pictureRegex.exec(html)) !== null) {
    const before = results.length
    const inner = pictureMatch[1]
    const candidates = [
      ...Array.from(inner.matchAll(/<source[^>]+>/gi)).flatMap((m) => srcsetCandidates(m[0])),
      ...Array.from(inner.matchAll(/<img[^>]+>/gi)).flatMap((m) => srcsetCandidates(m[0])),
    ].sort((a, b) => b.width - a.width)

    const fallbackSrc = inner
      .match(/<img[^>]+>/i)?.[0]
      ?.match(/\bsrc=["']([^"']+)["']/i)?.[1]

    if (candidates[0]) {
      add(candidates[0].url, fallbackSrc)
    } else if (fallbackSrc && !fallbackSrc.startsWith("data:")) {
      // No srcset anywhere in the block: the plain src is all this
      // picture offers, and is its own identity.
      add(fallbackSrc)
    }

    // Only a block that yielded something is taken away from the <img>
    // loop. One that yielded nothing is usually a lazy-loading <img>
    // holding its real address in a data- attribute — which that loop
    // knows how to read and this does not. Leaving it there costs a
    // duplicate at worst, and `seen` settles those; removing it would
    // lose the photograph outright.
    if (results.length > before) handled.push(pictureMatch[0])
  }
  for (const block of handled) remaining = remaining.replace(block, "")

  // Match src, data-src, data-lazy-src, data-original attributes
  const imgTagRegex = /<img[^>]+>/gi
  let match
  while ((match = imgTagRegex.exec(remaining)) !== null) {
    const tag = match[0]

    // Skip small images
    const widthMatch = tag.match(/width=["']?(\d+)/i)
    const heightMatch = tag.match(/height=["']?(\d+)/i)
    if (widthMatch && parseInt(widthMatch[1]) < 200) continue
    if (heightMatch && parseInt(heightMatch[1]) < 200) continue

    // Pick ONE best URL per tag. srcset's largest wins when present —
    // otherwise many sites put the low-res thumbnail in `src` and only
    // expose the full-res variant via srcset (e.g. i29.nl /_headerSmall/
    // in src, /_headerExtraLarge/ in srcset at 1600w).
    let bestSrc: string | null = null

    const srcsetMatch = tag.match(/srcset=["']([^"']+)["']/i)
    if (srcsetMatch?.[1]) {
      const candidates = srcsetMatch[1]
        .split(",")
        .map((s) => s.trim().split(/\s+/))
        .filter((c) => c[0])
      candidates.sort((a, b) => {
        const aW = parseInt(a[1]?.replace(/[wx]$/, "") ?? "0")
        const bW = parseInt(b[1]?.replace(/[wx]$/, "") ?? "0")
        return bW - aW
      })
      if (candidates[0]?.[0]) bestSrc = candidates[0][0]
    }

    if (!bestSrc) {
      for (const attr of ["data-full", "data-original", "data-lazy-src", "data-src", "src"]) {
        const attrMatch = tag.match(new RegExp(`${attr}=["']([^"']+)["']`, "i"))
        if (attrMatch?.[1] && !attrMatch[1].startsWith("data:")) {
          bestSrc = attrMatch[1]
          break
        }
      }
    }

    if (bestSrc) add(bestSrc)
  }

  // Match WordPress gallery links: <a href="...jpg">
  const linkRegex = /<a[^>]+href=["']([^"']+\.(?:jpe?g|png|webp))["'][^>]*>/gi
  while ((match = linkRegex.exec(html)) !== null) {
    add(match[1])
  }

  // Match background-image URLs in style attributes
  const bgRegex = /background(?:-image)?:\s*url\(["']?([^"')]+)["']?\)/gi
  while ((match = bgRegex.exec(html)) !== null) {
    if (!match[1].startsWith("data:")) add(match[1])
  }

  // Match data-image, data-bg, data-thumb and similar attributes on any element
  const dataAttrRegex = /data-(?:image|bg|thumb|full|large|zoom|hi-res|hires|original-src|src-retina)=["']([^"']+)["']/gi
  while ((match = dataAttrRegex.exec(html)) !== null) {
    if (!match[1].startsWith("data:")) add(match[1])
  }

  // Match image URLs in inline JavaScript (common gallery/slider patterns)
  // Catches: image.Link patterns, JSON image arrays, and quoted image paths
  const jsImageRegex = /["']([^"']*\/(?:PRProjects|projects|portfolio|gallery|uploads|images|media|wp-content\/uploads)\/[^"']*\.(?:jpe?g|png|webp))["']/gi
  while ((match = jsImageRegex.exec(html)) !== null) {
    add(match[1])
  }

  // Match common JS gallery data: {src: "...", url: "...", image: "..."}
  const jsObjRegex = /(?:src|url|image|href|path|file)["']?\s*[:=]\s*["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/gi
  while ((match = jsObjRegex.exec(html)) !== null) {
    if (!match[1].startsWith("data:") && match[1].length > 10) add(match[1])
  }

  return results.slice(0, 30)
}

/** Just the addresses, for callers that have nothing to merge against. */
function extractImagesFromRawHtml(html: string, baseUrl: string): string[] {
  return extractImagesWithIdentity(html, baseUrl).map((i) => i.url)

}

// ─── JSDOM fallback helpers ───────────────────────────────────────────────────

/** Strip scripts/styles/nav/footer from HTML and return readable plain text */
function extractReadableText(doc: Document): string {
  const clone = doc.documentElement.cloneNode(true) as HTMLElement

  for (const selector of ["script", "style", "nav", "footer", "header", "aside", "noscript", "iframe", "svg"]) {
    clone.querySelectorAll(selector).forEach((el) => el.remove())
  }

  const mainEl =
    clone.querySelector("main") ||
    clone.querySelector('[role="main"]') ||
    clone.querySelector("article") ||
    clone.querySelector(".content") ||
    clone.querySelector("#content") ||
    clone.body

  const text = (mainEl?.textContent ?? clone.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 6000)

  return text
}

/** Extract image URLs from JSDOM document */
function extractImagesFromDom(doc: Document, baseUrl: string): string[] {
  const seen = new Set<string>()
  const results: string[] = []

  const add = (rawSrc: string) => {
    try {
      const src = cleanImageSrc(rawSrc)
      const abs = new URL(src, baseUrl).toString()
      if (seen.has(abs)) return
      if (/\.(svg|ico|gif)(\?|$)/i.test(abs)) return
      if (/logo|icon|avatar|favicon|sprite|placeholder/i.test(abs)) return
      if (/\/elementor\/thumbs\//i.test(abs)) return
      seen.add(abs)
      results.push(abs)
    } catch { /* ignore invalid URLs */ }
  }

  const ogImage = doc.querySelector('meta[property="og:image"]')?.getAttribute("content")
  if (ogImage) add(ogImage)

  const clone = doc.documentElement.cloneNode(true) as HTMLElement
  for (const sel of ["script", "style", "nav", "footer", "header", "aside", "noscript"]) {
    clone.querySelectorAll(sel).forEach((el) => el.remove())
  }
  const mainEl =
    clone.querySelector("main") ||
    clone.querySelector('[role="main"]') ||
    clone.querySelector("article") ||
    clone.body

  mainEl?.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src") || img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original")
    if (!src) return
    const w = parseInt(img.getAttribute("width") ?? "0", 10)
    const h = parseInt(img.getAttribute("height") ?? "0", 10)
    if ((w && w < 200) || (h && h < 200)) return
    add(src)
  })

  // Extract background-image from style attributes
  mainEl?.querySelectorAll("[style]").forEach((el) => {
    const style = el.getAttribute("style") ?? ""
    const bgMatch = style.match(/background(?:-image)?:\s*url\(["']?([^"')]+)["']?\)/i)
    if (bgMatch?.[1] && !bgMatch[1].startsWith("data:")) add(bgMatch[1])
  })

  // Extract image URLs from inline scripts (JS galleries)
  const fullHtml = doc.documentElement.outerHTML
  const jsImageRegex = /["']([^"']*\/(?:PRProjects|projects|portfolio|gallery|uploads|images|media|wp-content\/uploads)\/[^"']*\.(?:jpe?g|png|webp))["']/gi
  let jsMatch
  while ((jsMatch = jsImageRegex.exec(fullHtml)) !== null) {
    add(jsMatch[1])
  }

  return results.slice(0, 30)
}

// ─── Claude extraction ───────────────────────────────────────────────────────

// The model occasionally emits literal newlines inside JSON string
// values (invalid JSON) — repair by escaping control characters that
// occur inside string literals. Shared by extraction + regenerate.
export const escapeCtrlInJsonStrings = (src: string): string => {
  let out = ""
  let inStr = false
  let esc = false
  for (const ch of src) {
    if (inStr) {
      if (esc) { out += ch; esc = false; continue }
      if (ch === "\\") { out += ch; esc = true; continue }
      if (ch === '"') { inStr = false; out += ch; continue }
      if (ch === "\n") { out += "\\n"; continue }
      if (ch === "\r") { continue }
      if (ch === "\t") { out += "\\t"; continue }
      out += ch
    } else {
      if (ch === '"') inStr = true
      out += ch
    }
  }
  return out
}

/** Use Claude to intelligently extract structured project data */
/** Extra instructie bij een ruimteproject: de tekst gaat over de ruimte
 *  die het bedrijf maakte (de keuken, de tuin), niet over het gebouw. */
function spaceProjectInstructions(brief: SpaceBrief): string {
  const list = brief.spaces.map((sp) => `"${sp.slug}" (${sp.label})`).join(", ")
  return `

SPACE PROJECT. This page is imported by a company that designs or builds one specific space, not whole buildings. The project is the space they made, not the house it sits in. The spaces this company makes: ${list}.
- Decide which of those spaces this page shows and return its slug as "primary_space" (string, one of: ${brief.spaces.map((sp) => `"${sp.slug}"`).join(", ")}). Pick the one the text and photos are mostly about; if unsure, the first space in the list.
- title: names the space and its character, e.g. "Warm kitchen with natural stone" / "Warme keuken met natuursteen", "Landscape garden around a farmhouse" / "Landschapstuin rond een boerderij". Never a title about the house ("Historic villa in Apeldoorn renovated").
- description and body: about the space itself: its design, layout, materials, details, how it is used, and how it relates to the rooms or landscape around it. The building is context only, at most one clause. Do not describe the architecture, renovation or interior of the rest of the house.
- scope and building_type: return null for both; a space project has neither.`
}

/**
 * Regels die een fotograaf noemen, uit de HELE pagina: de vermelding staat
 * vaak onderaan, voorbij het stuk tekst dat de extractie krijgt.
 */
function creditLinesOf(text: string): string[] {
  const lines = text.split(/\n+/).map((l) => l.replace(/[*_#>|]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean)
  // Een losse label-regel met de naam eronder, zoals in een specificatielijst
  // ("Photography" / "Tim van de Velde").
  const LABEL = /^(photography|photographer|photos?|images?|fotografie|fotograaf|foto'?s|beeld|beelden)\s*:?$/i
  const INLINE = /(fotograf(ie|e)\b|foto'?s?\s*(door|by|:)|beeld\s*(door|:)|photo(graphy|graph|s)?\s*(by|credit|:)|images?\s*(by|:)|©|\(c\)\s*\w)/i
  const out: string[] = []
  for (let i = 0; i < lines.length && out.length < 10; i++) {
    const line = lines[i]
    if (LABEL.test(line) && lines[i + 1] && lines[i + 1].length <= 80) { out.push(`${line.replace(/:$/, "")}: ${lines[i + 1]}`); i++; continue }
    if (line.length >= 4 && line.length <= 240 && INLINE.test(line)) out.push(line)
  }
  return out
}

async function extractWithClaude(pageText: string, pageUrl: string, imageUrls: string[] = [], spaceBrief: SpaceBrief | null = null, sectorHint: ProjectSector | null = null, creditLines: string[] = []): Promise<ExtractedProject> {
  const client = new Anthropic()

  // Visual grounding: portfolio pages are often image-heavy and text-thin,
  // which made the text-only extraction correctly return null descriptions.
  // A few photos give the model the same footing the regenerate flow has.
  // avif/svg are unsupported by the API's URL image source; skip those.
  const photoBlocks = imageUrls
    .filter((u) => !/\.(avif|svg)(\?|$)/i.test(u))
    .slice(0, 4)
    .map((u) => ({ type: "image" as const, source: { type: "url" as const, url: u } }))

  const createExtraction = (withPhotos: boolean) => client.messages.create({
    // Sonnet, not Haiku: the extraction now also writes the long-form
    // "Read more" body in both languages — the same quality bar as the
    // seo_body regenerate/batch pipeline.
    model: "claude-sonnet-5",
    max_tokens: 3000,
    system: `You are an expert at extracting structured data from architecture and interior design project pages.
Given the text content of a web page (and, when attached, photos from that page), extract the following fields as JSON. The photos are part of the evidence — use them for the description, body, building_type and style even when the text is thin.
Only return a valid JSON object — no prose, no markdown, no code fences.

Fields:
- is_relevant_project (boolean): true if this page is a single, specific project showcase — residential (villa, house, apartment, townhouse, bungalow, chalet, garden), commercial (restaurant, café, hotel, bar, retail, office, gallery, gym, spa, salon), or institutional (school, museum, healthcare). Any architecture, interior design, construction, real estate, or fit-out project on a single page counts. Return false ONLY for clearly non-project pages: company about / contact / team / careers pages, blog index, general service descriptions, product catalogues, portfolio index pages that list many projects without focusing on one, or pages without any photos or design content. When unsure, default to true.
- translations (object): bilingual title + description + body, in both English (en) and Dutch (nl). Required shape: { "en": { "title": string, "description": string, "body": string }, "nl": { "title": string, "description": string, "body": string } }. Escape newlines inside JSON strings as \\n. Rules:
  - title (max 120 chars each language): The project name ONLY — strip location, city, company/studio name, and separators (e.g. " - ", " | "). For example, "Moderne villa met horizontale belijning - Diepenveen - Atelier 3" should become "Modern villa with horizontal lines" (en) / "Moderne villa met horizontale belijning" (nl). If no clear project name exists, derive one from the content.
  - description (3-4 sentences, 60-100 words, max 700 chars each language): Third-person professional prose. Capture the project's essence and one or two key design decisions. Write each language NATIVELY — don't translate word-for-word; produce idiomatic prose that reads naturally in that language. Base the description on the page text AND the attached photos — an image-heavy page with thin text still deserves a real description of what the photos show. Only set description to null in BOTH languages when neither text nor photos carry any usable project content.
  - body (140-200 words, 2-3 short paragraphs separated by blank lines, each language): A continuation shown behind a "Read more" link after the description. Quiet, magazine-like tone; no superlatives, no marketing filler. Only facts present in the page text or visible in the attached photos — never invent materials, dimensions or client details. Do not repeat the description's sentences. Write each language natively. If the page text is too thin for a factual continuation, set body to null in BOTH languages.
- project_year (number | null): The year the PROJECT was completed / delivered (4-digit integer) — not the original construction year of the building. Return null if not found.
- scope (string | null): The project scope. MUST be one of: "New Build", "Renovation", "Interior Design". Return null if unclear.
- location (string | null): City and/or country, e.g. "Amsterdam, Netherlands". Return null if not found.
- sector (string): "residential" for homes and their gardens (houses, villas, apartments, holiday homes, private interiors), "public" for everything people visit or work in: hotels, restaurants, bars, shops, showrooms, offices, wellness and sports venues, cultural and public buildings.${sectorHint ? ` This project is known to be "${sectorHint}".` : ""}
- building_type (string | null): The project type. For a residential project MUST be one of: "villa", "apartment", "townhouse", "bungalow", "chalet", "farm", "extension" (use "farm" for farmhouses and farm conversions). For a public project MUST be one of: ${PUBLIC_TYPES.map((t) => `"${t.slug}" (${t.covers})`).join(", ")} — classified by what the place IS now, not by the building it sits in. Return null if none of these fit.
- photographer (object | null): the photographer credited for the photos of this project, as { "name": string, "website": string | null } — e.g. "Fotografie: Ewout Huibers" gives { "name": "Ewout Huibers", "website": null }; use the link next to the credit as website when there is one. Only a photographer: never the architect, designer, studio or builder of the project, and not a generic copyright line of the site owner. null when no photographer is credited.
- venue_name (string | null): ONLY for a public project: the name of the place itself as visitors know it — the hotel, restaurant, bar, shop, office or institution (e.g. "Hotel Casa", "Restaurant De Kas", "Rijksmuseum"), without words describing the work like "renovation" or "interior". null for residential projects, or when the page does not name the place.
- style (string | null): The design style. MUST be one of: "modern", "minimalist", "contemporary", "scandinavian", "industrial", "mid-century-modern", "traditional", "transitional", "eclectic", "farmhouse", "coastal", "mediterranean", "bohemian", "rustic", "urban-modern". Return null if unclear.${spaceBrief ? spaceProjectInstructions(spaceBrief) : ""}`,
    messages: [
      {
        role: "user",
        content: [
          ...(withPhotos ? photoBlocks : []),
          { type: "text" as const, text: `Page URL: ${pageUrl}\n\nPage text:\n${pageText}${creditLines.length ? `\n\nCredit lines found elsewhere on the page:\n${creditLines.join("\n")}` : ""}` },
        ],
      },
    ],
  })
  // One retry on transient API failures — mirrors regenerateDescription.
  // A 4xx with photos attached (unfetchable/oversized/unsupported image)
  // retries once WITHOUT photos rather than failing the import.
  let message
  try {
    message = await createExtraction(photoBlocks.length > 0)
  } catch (apiErr: any) {
    const status = apiErr?.status ?? 0
    if (status === 429 || status >= 500 || apiErr?.error?.type === "overloaded_error") {
      await new Promise((r) => setTimeout(r, 2000))
      message = await createExtraction(photoBlocks.length > 0)
    } else if (status >= 400 && photoBlocks.length > 0) {
      message = await createExtraction(false)
    } else {
      throw apiErr
    }
  }

  const rawText = message.content.find((b) => b.type === "text")?.text ?? "{}"
  const text = rawText.replace(/```json?\n?/g, "").replace(/```/g, "").trim()
  // Multi-paragraph body strings occasionally arrive with literal
  // newlines — extract the {...} span and repair before giving up
  // (a throw here falls back to jsdom metadata extraction).
  const jsonStart = text.indexOf("{")
  const jsonEnd = text.lastIndexOf("}")
  const candidate = jsonStart !== -1 && jsonEnd > jsonStart ? text.slice(jsonStart, jsonEnd + 1) : text
  let parsed: any
  try {
    parsed = JSON.parse(candidate)
  } catch {
    parsed = JSON.parse(escapeCtrlInJsonStrings(candidate))
  }

  const currentYear = new Date().getFullYear()
  const year = parseInt(parsed.project_year ?? parsed.building_year, 10)

  const sector: ProjectSector = sectorHint ?? (typeof parsed.sector === "string" && parsed.sector.trim().toLowerCase() === "public" ? "public" : "residential")
  const validBuildingTypes = sector === "public" ? PUBLIC_TYPE_SLUGS : RESIDENTIAL_TYPE_SLUGS
  const validStyles = ["modern", "minimalist", "contemporary", "scandinavian", "industrial", "mid-century-modern", "traditional", "transitional", "eclectic", "farmhouse", "coastal", "mediterranean", "bohemian", "rustic", "urban-modern"]

  // Canonicalise scope to a known slug, then write back the English display
  // string to DB (compat with existing rows). canonicalizeScope accepts
  // Claude's expected output as well as any legacy variant.
  const { canonicalizeScope: canonScope, translateScope: renderScope } = await import("@/lib/project-translations")
  const scopeSlug = canonScope(typeof parsed.scope === "string" ? parsed.scope : null)
  const rawScope = scopeSlug ? renderScope(scopeSlug, "en") : null

  const rawBuildingType = typeof parsed.building_type === "string" ? parsed.building_type.trim().toLowerCase() : null
  const rawStyle = typeof parsed.style === "string" ? parsed.style.trim().toLowerCase() : null

  // Parse the bilingual title + description block. Falls back to legacy
  // flat shape ({ title, description }) when Claude returns the old
  // format — keeps the function backwards-compatible for any caller
  // that hasn't been updated.
  const trText = (v: any, max: number): string =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, max) : ""
  const trDesc = (v: any): string | null => {
    const t = trText(v, 700)
    return t || null
  }

  const trBlock = (parsed.translations && typeof parsed.translations === "object") ? parsed.translations : null
  const flatTitle = trText(parsed.title, 120)
  const flatDesc = trDesc(parsed.description)

  const title_en = trText(trBlock?.en?.title, 120) || flatTitle || "Untitled Project"
  const title_nl = trText(trBlock?.nl?.title, 120) || title_en
  const description_en = trDesc(trBlock?.en?.description) ?? flatDesc
  const description_nl = trDesc(trBlock?.nl?.description) ?? description_en
  const trBody = (v: any): string | null => {
    const t = trText(v, 2500)
    return t || null
  }
  const body_en = trBody(trBlock?.en?.body)
  const body_nl = trBody(trBlock?.nl?.body) ?? body_en

  return {
    title: title_en,
    description: description_en,
    title_en,
    title_nl,
    description_en,
    description_nl,
    body_en,
    body_nl,
    building_year: !isNaN(year) && year >= 1800 && year <= currentYear + 1 ? year : null,
    scope: spaceBrief ? null : rawScope, // already canonicalised above; null if Claude returned something unknown
    location: typeof parsed.location === "string" && parsed.location.trim()
      ? parsed.location.trim().slice(0, 120)
      : null,
    building_type: !spaceBrief && rawBuildingType && validBuildingTypes.includes(rawBuildingType) ? rawBuildingType : null,
    sector,
    style: rawStyle && validStyles.includes(rawStyle) ? rawStyle : null,
    is_relevant_project: parsed.is_relevant_project === true,
    photographer: parsed.photographer && typeof parsed.photographer.name === "string" && parsed.photographer.name.trim().length >= 3
      ? { name: parsed.photographer.name.trim().slice(0, 120), website: typeof parsed.photographer.website === "string" && parsed.photographer.website.trim() ? parsed.photographer.website.trim() : null }
      : null,
    venue_name: sector === "public" && typeof parsed.venue_name === "string" && parsed.venue_name.trim().length >= 2
      ? parsed.venue_name.trim().slice(0, 120)
      : null,
    primary_space: spaceBrief && typeof parsed.primary_space === "string" && spaceBrief.spaces.some((sp) => sp.slug === parsed.primary_space.trim())
      ? parsed.primary_space.trim()
      : null,
  }
}

/** Fallback: extract basic fields from jsdom meta tags */
function extractWithJsdom(doc: Document): ExtractedProject {
  const getMeta = (selector: string, attr = "content") =>
    doc.querySelector(selector)?.getAttribute(attr)?.trim() ?? ""

  const title = cleanPageTitle(
    getMeta('meta[property="og:title"]') ||
    getMeta('meta[name="title"]') ||
    doc.querySelector("h1")?.textContent?.trim() ||
    doc.title?.trim() ||
    "Untitled Project"
  )

  const description = (
    getMeta('meta[property="og:description"]') ||
    getMeta('meta[name="description"]') ||
    ""
  ).slice(0, 800) || null

  let building_year: number | null = null
  try {
    const jsonLdEl = doc.querySelector('script[type="application/ld+json"]')
    if (jsonLdEl?.textContent) {
      const ld = JSON.parse(jsonLdEl.textContent)
      const raw = ld.dateCreated ?? ld.datePublished ?? ld.year
      if (raw) {
        const parsed = parseInt(String(raw).slice(0, 4), 10)
        const currentYear = new Date().getFullYear()
        if (!isNaN(parsed) && parsed >= 1800 && parsed <= currentYear) {
          building_year = parsed
        }
      }
    }
  } catch { /* ignore malformed JSON-LD */ }

  return {
    title,
    description,
    title_en: title,
    title_nl: title,
    description_en: description,
    description_nl: description,
    body_en: null,
    body_nl: null,
    building_year,
    scope: null,
    location: null,
    building_type: null,
    style: null,
    is_relevant_project: true,
  }
}

// ─── Main scrape action ──────────────────────────────────────────────────────

/**
 * Fetch one page, twice if we have to.
 *
 * We introduce ourselves honestly as ArcoBot, and a fair number of
 * hosts reject an unknown bot UA on sight — before looking at what is
 * being asked for, and including robots.txt. One retry as an ordinary
 * browser is the difference between importing a site and not. This is
 * a single public page a person just asked us to fetch on their behalf,
 * not a crawl, so the plain UA is an accurate description of what is
 * happening. Impersonating a search engine would not be, and we don't.
 */
const IMPORT_BOT_UA = "Mozilla/5.0 (compatible; ArcoBot/1.0; +https://arco.nl)"
const IMPORT_BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

async function fetchImportPage(url: string, timeoutMs = 12000): Promise<Response> {
  const asBot = await fetch(url, {
    headers: { "User-Agent": IMPORT_BOT_UA },
    signal: AbortSignal.timeout(timeoutMs),
  })
  // 401/403 is "not you", 429 is "not so fast" — the three answers that
  // are about the caller rather than the page.
  if (![401, 403, 429].includes(asBot.status)) return asBot

  console.log(`[scrape] ${asBot.status} as ArcoBot — retrying as a browser`)
  return fetch(url, {
    headers: {
      "User-Agent": IMPORT_BROWSER_UA,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "nl-NL,nl;q=0.9,en;q=0.8",
    },
    signal: AbortSignal.timeout(timeoutMs),
  })
}


export type ImportOwner =
  /** Admin of achtergrond: het bedrijf zelf is eigenaar (service-rol). */
  | { kind: "company"; companyId: string }
  /** De gebruiker importeert voor zijn eigen bedrijf, als teamlid. */
  | { kind: "member"; companyId: string; professionalId: string; email: string }

export async function importProjectFromUrl(opts: {
  /** Voor de projectrijen: de gebruiker (RLS) of de service-rol. */
  supabase: any
  service: any
  url: URL
  /** Wordt projects.client_id. */
  actorUserId: string
  owner: ImportOwner | null
  /** Taal van de hoofdtitel ("Dutch", "English"); de andere komt in translations. */
  localeName: string
  /** Bekend uit de inventarisatie; anders bepaalt de extractie het zelf. */
  sector?: ProjectSector
  /** Public projecttype uit de inventarisatie, als de extractie er geen vindt. */
  typeHint?: string | null
  /** Land (ISO-code) uit de inventarisatie, als de geocodering niets vindt. */
  countryHint?: string | null
}): Promise<ScrapeResult & { duplicate?: boolean }> {
  const { supabase, url } = opts
  const user = { id: opts.actorUserId }
  const resolvedCompanyId: string | null = opts.owner?.companyId ?? null

  // 3b. Wat dit bedrijf publiceert, vóór het lezen van de pagina: bij een
  // ruimteproject (keukenbouwer, tuinontwerper) schrijft de extractie
  // over de ruimte in plaats van over het huis eromheen.
  const { getCompanyPublishOptions } = await import("@/lib/projects/publish-options")
  const publishClient = opts.service
  const publish = resolvedCompanyId ? await getCompanyPublishOptions(publishClient, resolvedCompanyId) : null
  // Public kent geen ruimteprojecten: een hotel van een keukenbouwer is
  // gewoon een project.
  const isPartialImport = publish?.defaultKind === "partial" && opts.sector !== "public"
  const spaceBrief: SpaceBrief | null = isPartialImport && publish && publish.spaces.length > 0
    ? { spaces: publish.spaces.map((sp) => ({ slug: sp.slug, label: spaceLabelSingular(sp.slug, "en") ?? sp.slug })) }
    : null

  // 3c. Check for duplicate imports — same source URL already imported
  const normalizedUrl = url.toString().replace(/\/+$/, "").toLowerCase()
  {
    const { data: existingProject } = await supabase
      .from("projects")
      .select("id")
      .eq("source_url", normalizedUrl)
      .maybeSingle()

    if (existingProject) {
      return {
        projectId: existingProject.id,
        title: "Existing project",
        duplicate: true,
      } as any
    }
  }

  // 4. Fetch and extract page content
  //
  // Two ways in, and they are not equals. Firecrawl renders JavaScript
  // and gets past bot protection, so it sees lazy-loaded galleries that
  // a plain fetch never will — on our own imports that is four photos
  // per project. It goes first, always. Our own fetch is the rescue for
  // when Firecrawl itself is unavailable (no key, outage, credits), not
  // an equivalent route.
  let pageText!: string
  let creditLines: string[] = []
  let imageUrls!: string[]
  let extracted!: ExtractedProject
  let haveContent = false

  if (process.env.FIRECRAWL_API_KEY) {
    // ── Primary: Firecrawl (handles JS rendering, anti-bot, lazy images) ──
    try {
      const firecrawl = new Firecrawl({ apiKey: process.env.FIRECRAWL_API_KEY })
      // Fixed 3s wait — enough for most JS-heavy portfolio sites (Squarespace,
      // WordPress, custom galleries) to hydrate their images while cutting
      // 7s off the previous 10s baseline. Firecrawl's action API supports
      // selector-based waits, but only *without* a millisecond cap — so a
      // slow/broken site would stall the entire scrape. The <10 images
      // fallback path below handles cases where 3s isn't enough.
      const result = await firecrawl.scrape(url.toString(), {
        formats: ["markdown", "html"],
        timeout: 45000,
        waitFor: 3000,
      }) as any

      if (!result || (!result.markdown && !result.metadata)) {
        return { error: "Could not fetch that page. Is the site publicly accessible?" }
      }

      creditLines = creditLinesOf(result.markdown ?? "")
      pageText = (result.markdown ?? "").slice(0, 6000)
      const ogImage = result.metadata?.ogImage ?? undefined
      imageUrls = extractImagesFromMarkdown(result.markdown ?? "", url.toString(), ogImage)

      /**
       * The HTML pass REPLACES, it does not only append.
       *
       * Firecrawl's markdown flattens a <picture> to its <img src>, so
       * the list above already holds the small compatibility copy of
       * every such photograph. Reading the HTML finds the same photo at
       * full width under a different URL — and comparing strings, as
       * this did, could only conclude "new photo". The result was the
       * worst of both: the small version kept its place, the big one
       * arrived as a duplicate, and between them they ate the 30-image
       * budget. Measured on paulderuiter.nl after the <picture> fix
       * shipped: 24 photos at 800px, 5 at 3000px, several of them the
       * same photograph twice.
       *
       * So an HTML image whose identity matches something already in
       * the list takes that slot, keeping the order the markdown gave
       * us and the resolution the HTML found.
       */
      // Catches lazy-loaded, srcset, data-src and JS galleries.
      if (result.html) mergeImagesByIdentity(imageUrls, result.html, url.toString())
      // The full raw HTML, script blocks included, for AJAX galleries.
      if (result.rawHtml || result.html) {
        mergeImagesByIdentity(imageUrls, result.rawHtml ?? result.html, url.toString())
      }

      // If we found very few images, try CMS-specific API discovery
      if (imageUrls.length < 10 && (result.html || result.rawHtml)) {
        try {
          const cmsImages = await tryDiscoverCmsImages(result.rawHtml ?? result.html, url.toString())
          for (const img of cmsImages) {
            if (!imageUrls.includes(img)) imageUrls.push(img)
          }
          if (cmsImages.length > 0) {
            console.log(`[scrape] CMS discovery found ${cmsImages.length} additional images`)
          }
        } catch (err) {
          console.log("[scrape] CMS image discovery failed:", err)
        }
      }

      // If Firecrawl still returned very few images, fall back to a
      // direct fetch + JSDOM parse which often picks up images that
      // Firecrawl's renderer missed (e.g. custom CSS-grid layouts,
      // anchor-wrapped gallery thumbnails, DotNetNuke lightbox links).
      if (imageUrls.length < 10) {
        try {
          console.log(`[scrape] Firecrawl found only ${imageUrls.length} images — trying direct fetch fallback`)
          const directRes = await fetchImportPage(url.toString(), 15000)
          if (directRes.ok) {
            const directHtml = await directRes.text()
            const directImages = extractImagesFromRawHtml(directHtml, url.toString())
            for (const img of directImages) {
              if (!imageUrls.includes(img)) imageUrls.push(img)
            }
            if (directImages.length > 0) {
              console.log(`[scrape] Direct fetch fallback found ${directImages.length} additional images`)
            }
          }
        } catch (err) {
          console.log("[scrape] Direct fetch fallback failed:", err)
        }
      }

      imageUrls = dedupKeepLargest(imageUrls).slice(0, 30)
      console.log(`[scrape] Found ${imageUrls.length} images from ${url.toString()}`)

      // Extract structured data with Claude (or basic fallback)
      console.log("[scrape] ANTHROPIC_API_KEY set:", !!process.env.ANTHROPIC_API_KEY, "pageText length:", pageText.length)
      if (process.env.ANTHROPIC_API_KEY && pageText.length > 50) {
        try {
          extracted = await extractWithClaude(pageText, url.toString(), imageUrls, spaceBrief, opts.sector ?? null, creditLines)
        } catch (err) {
          logger.error("Claude extraction failed", { url: url.toString() }, err as Error)
          // Basic fallback from Firecrawl metadata. The user explicitly
          // submitted this URL as a project, so trust them and let the
          // import proceed even though we couldn't classify the page.
          const fbTitle = cleanPageTitle(result.metadata?.title ?? result.metadata?.ogTitle ?? "Untitled Project")
          const fbDesc = (result.metadata?.description ?? result.metadata?.ogDescription ?? null)?.slice(0, 700) ?? null
          extracted = {
            title: fbTitle,
            description: fbDesc,
            title_en: fbTitle,
            title_nl: fbTitle,
            description_en: fbDesc,
            description_nl: fbDesc,
            body_en: null,
            body_nl: null,
            building_year: null,
            scope: null,
            location: null,
            building_type: null,
            style: null,
            is_relevant_project: true,
          }
        }
      } else {
        // No Claude key available (or page text too short) — same trust
        // rule applies; without classification we accept the URL.
        const fbTitle = (result.metadata?.title ?? result.metadata?.ogTitle ?? "Untitled Project").slice(0, 120)
        const fbDesc = (result.metadata?.description ?? result.metadata?.ogDescription ?? null)?.slice(0, 700) ?? null
        extracted = {
          title: fbTitle,
          description: fbDesc,
          title_en: fbTitle,
          title_nl: fbTitle,
          description_en: fbDesc,
          description_nl: fbDesc,
          body_en: null,
          body_nl: null,
          building_year: null,
          scope: null,
          location: null,
          building_type: null,
          style: null,
          is_relevant_project: true,
        }
      }
      haveContent = true
    } catch (err: any) {
      const msg = err?.message ?? String(err)
      // Not fatal any more: a bad key, an outage or an exhausted plan
      // used to end the import here, even for the many sites our own
      // fetch handles perfectly well. Logged at error level because it
      // still means the good path is down and someone should look.
      logger.error("Firecrawl scrape failed — falling back to a direct fetch", { url: url.toString(), firecrawlError: msg }, err as Error)
      console.log(`[scrape] Firecrawl failed (${msg}) — falling back to a direct fetch`)
    }
  }

  if (!haveContent) {
    // ── Rescue: fetch + JSDOM (no JS rendering) ──
    let html: string
    try {
      const res = await fetchImportPage(url.toString())
      if (!res.ok) {
        // A refusal is not a failure to explain — it is an answer, and
        // the reader's next move is the manual route, not another URL
        // on the same blocked site.
        if ([401, 403, 429].includes(res.status)) {
          return {
            error: "That site blocks automated visits — fill the project in manually.",
            code: "blocked",
          }
        }
        return { error: `Could not fetch that page (${res.status}).` }
      }
      const ct = res.headers.get("content-type") ?? ""
      if (!ct.includes("text/html")) return { error: "That URL does not appear to be a web page." }
      html = await res.text()
    } catch (err) {
      logger.error("Scrape fetch failed", { url: url.toString() }, err as Error)
      return { error: "Could not reach that URL. Is the site publicly accessible?" }
    }

    const dom = new JSDOM(html, { url: url.toString() })
    const doc = dom.window.document

    imageUrls = extractImagesFromDom(doc, url.toString())

    // Augment DOM extraction with raw-HTML regex — catches anchor-wrapped
    // gallery thumbnails (e.g. `<a href="…jpg"><img …>`) that our DOM walker
    // only captures via <img>, missing the full-res href. Same merge as
    // the Firecrawl path above: the DOM walker reads a <picture> as its
    // small <img>, so this must be able to replace and not only add.
    mergeImagesByIdentity(imageUrls, html, url.toString())

    // If few images found, try CMS-specific API discovery
    if (imageUrls.length < 10) {
      try {
        const cmsImages = await tryDiscoverCmsImages(html, url.toString())
        for (const img of cmsImages) {
          if (!imageUrls.includes(img)) imageUrls.push(img)
        }
      } catch {}
    }
    imageUrls = dedupKeepLargest(imageUrls).slice(0, 30)

    if (process.env.ANTHROPIC_API_KEY) {
      try {
        pageText = extractReadableText(doc)
        creditLines = creditLinesOf(doc.body?.textContent ? doc.body.textContent.replace(/\t/g, "\n") : pageText)
        extracted = await extractWithClaude(pageText, url.toString(), imageUrls, spaceBrief, opts.sector ?? null, creditLines)
      } catch (err) {
        logger.error("Claude extraction failed, falling back to jsdom", { url: url.toString() }, err as Error)
        extracted = extractWithJsdom(doc)
      }
    } else {
      extracted = extractWithJsdom(doc)
    }
  }

  // 5. Content relevance check — only block when the page truly has
  // nothing project-shaped on it (no images at all). Claude's
  // `is_relevant_project` flag stays advisory: it's useful for guiding
  // metadata extraction but biased toward residential examples in the
  // prompt, so commercial / restaurant / hotel pages get false-negatived
  // too often. The user explicitly submitted this URL — if we managed
  // to pull at least one image off it, let the import proceed.
  if (!extracted.is_relevant_project && imageUrls.length === 0) {
    return { error: "This page doesn't appear to be a project. Please link to a specific project page (e.g. a villa, renovation, or interior design project)." }
  }
  if (!extracted.is_relevant_project) {
    console.log("[scrape] is_relevant_project=false but images present — proceeding anyway.", { url: url.toString(), imageCount: imageUrls.length })
  }

  const { building_year, scope, location, style, title_en, title_nl, description_en, description_nl, body_en, body_nl } = extracted
  const sector: ProjectSector = extracted.sector ?? opts.sector ?? "residential"
  const building_type = extracted.building_type
    ?? (sector === "public" && opts.typeHint && PUBLIC_TYPE_SLUGS.includes(opts.typeHint) ? opts.typeHint : null)
  // Pick the locale to populate the primary title / description columns
  // with — falls back to English when the cookie's missing. The other
  // language always lives under translations.<locale>, so getProjectTranslation
  // can resolve it on the render side.
  const userLocaleName = opts.localeName
  const isNlUser = userLocaleName === "Dutch"
  const title = (isNlUser ? title_nl : title_en) || title_en
  const description = (isNlUser ? description_nl : description_en) ?? description_en
  console.log("[scrape] Extracted:", { title, scope, building_type, style, location, building_year, primaryLocale: isNlUser ? "nl" : "en" })

  // 6b. Resolve building_type slug to category UUID (for Type field)
  let buildingTypeCategoryId: string | null = null
  if (building_type) {
    const { data: cat } = await supabase
      .from("categories")
      .select("id")
      .eq("slug", building_type)
      .eq("is_active", true)
      .maybeSingle()
    buildingTypeCategoryId = cat?.id ?? null
    console.log(`[scrape] Building type "${building_type}" → category ID:`, buildingTypeCategoryId)
  }

  // 6c. Resolve style slug to taxonomy option UUID
  let styleOptionId: string | null = null
  if (style) {
    const { data: styleOpt } = await supabase
      .from("project_taxonomy_options")
      .select("id")
      .eq("slug", style)
      .eq("taxonomy_type", "project_style")
      .maybeSingle()
    styleOptionId = styleOpt?.id ?? null
    console.log(`[scrape] Style "${style}" → taxonomy ID:`, styleOptionId)
  }

  // 7. Generate unique slug and insert draft project
  // The slug check uses the authenticated client which is subject to RLS,
  // so we retry on unique constraint violations with a random suffix.
  const base = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60) || "project"

  // 6d. Geocode location via Google Maps to get structured address + coordinates
  // Fallback: strip country from "City, Country" format
  let addressCity: string | null = location ? location.split(",")[0].trim() : null
  let addressRegion: string | null = null
  // Land als ISO-code (migratie 385); zonder geocodering het land uit de
  // inventarisatie, anders NL.
  let countryCode: string = opts.countryHint && /^[A-Z]{2}$/.test(opts.countryHint) ? opts.countryHint : "NL"
  let addressCountry: string | null = null
  let addressFormatted: string | null = null
  let latitude: number | null = null
  let longitude: number | null = null

  if (location && process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) {
    try {
      const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(location)}&key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}`
      const geoRes = await fetch(geocodeUrl)
      const geoData = await geoRes.json()

      if (geoData.status === "OK" && geoData.results?.[0]) {
        const result = geoData.results[0]
        addressFormatted = result.formatted_address ?? location
        latitude = result.geometry?.location?.lat ?? null
        longitude = result.geometry?.location?.lng ?? null

        // Extract city and region from address components
        for (const comp of result.address_components ?? []) {
          if (comp.types?.includes("locality")) {
            addressCity = comp.long_name
          }
          if (comp.types?.includes("administrative_area_level_1")) {
            addressRegion = comp.long_name
          }
          if (comp.types?.includes("country") && typeof comp.short_name === "string" && /^[A-Z]{2}$/.test(comp.short_name)) {
            countryCode = comp.short_name
            addressCountry = comp.long_name ?? null
          }
        }
      }
    } catch (err) {
      logger.error("Geocode failed", { location }, err as Error)
    }
  }

  // Store initial title + description in translations for BOTH locales.
  // Claude now extracts each language natively in a single call, so we
  // can persist both up-front and getProjectTranslation will hand the
  // right one to the render layer based on the request locale.
  const initialTranslations: Record<string, any> = {}
  if (title_en || description_en || body_en) {
    initialTranslations.en = {}
    if (title_en) initialTranslations.en.title = title_en
    if (description_en) initialTranslations.en.description = description_en
    if (body_en) initialTranslations.en.seo_body = body_en
  }
  if (title_nl || description_nl || body_nl) {
    initialTranslations.nl = {}
    if (title_nl) initialTranslations.nl.title = title_nl
    if (description_nl) initialTranslations.nl.description = description_nl
    if (body_nl) initialTranslations.nl.seo_body = body_nl
  }

  // Wat dit bedrijf publiceert bepaalt de scope. Een keukenbouwer krijgt
  // geen "Interieur ontworpen" (geen optie voor hem) maar een deelproject
  // met de ruimte als scope; bij één toegestane ruimte staat die meteen,
  // anders kiest de fototagging de ruimte met de meeste foto's.
  // (publish en isPartialImport komen uit stap 3b.)
  // De scope moet er een zijn die het bedrijf ziet (migratie 314): een
  // interieurarchitect krijgt geen Nieuwbouw. Is de gelezen scope niet
  // toegestaan, dan de enige toegestane als er maar één is, anders leeg —
  // de scope-detectie na het taggen vult hem dan, binnen dezelfde grens.
  const { canonicalizeScope: canonImportScope, translateScope: renderImportScope } = await import("@/lib/project-translations")
  const importScope = (() => {
    if (!publish) return scope
    const canon = canonImportScope(scope)
    if (canon && (publish.scopeSlugs as string[]).includes(canon)) return scope
    return publish.scopeSlugs.length === 1 ? renderImportScope(publish.scopeSlugs[0], "en") : null
  })()

  // Leest de extractie het als public, dan alsnog een gewoon project.
  const asPartial = isPartialImport && sector !== "public"

  const projectData = {
    title,
    description,
    // Extracted year = completion year -> projects.project_year (what the
    // "Jaar" spec in the details bar reads). building_year stays for the
    // building's original construction year, which pages rarely state.
    project_year: building_year,
    location: addressCity,
    address_city: addressCity,
    address_region: addressRegion,
    address_formatted: addressFormatted,
    country_code: countryCode,
    ...(addressCountry ? { address_country: addressCountry } : {}),
    latitude,
    longitude,
    project_type: asPartial ? null : importScope,
    kind: asPartial ? ("partial" as const) : ("project" as const),
    // De ruimte die de extractie koos, anders de enige ruimte van het
    // bedrijf; bij meerdere zonder keuze beslist de fototagging later.
    primary_space_id: asPartial && publish
      ? (publish.spaces.find((sp) => sp.slug === extracted.primary_space)?.id
        ?? (publish.spaces.length === 1 ? publish.spaces[0].id : null))
      : null,
    project_type_category_id: buildingTypeCategoryId,
    // Public: de naam van de plek (migratie 390); Google-verwijzing en
    // website worden na het aanmaken opgezocht (stap 13).
    venue_name: sector === "public" ? extracted.venue_name ?? null : null,
    style_preferences: styleOptionId ? [styleOptionId] : null,
    status: "draft" as const,
    sector,
    client_id: user.id,
    source_url: url.toString().replace(/\/+$/, "").toLowerCase(),
    translations: initialTranslations,
  }

  let project: { id: string } | null = null

  // Try base slug first, then with random suffixes on collision
  const slugCandidates = [
    base,
    `${base}-${Math.random().toString(36).slice(2, 6)}`,
    `${base}-${Date.now()}`,
  ]

  for (const candidate of slugCandidates) {
    const { data, error: insertError } = await supabase
      .from("projects")
      .insert({ ...projectData, slug: candidate })
      .select("id")
      .single()

    if (data) {
      project = data
      break
    }

    // If it's a unique constraint violation, try the next slug
    if (insertError?.code === "23505") continue

    // Any other error is fatal
    logger.error("Scrape project insert failed", { userId: user.id }, insertError as Error)
    return { error: "Could not create the project. Please try again." }
  }

  if (!project) {
    return { error: "Could not generate a unique URL for this project. Please try again." }
  }
  const created: { id: string } = project

  // 8. Insert project category (for Type display in edit page)
  if (buildingTypeCategoryId) {
    await supabase
      .from("project_categories")
      .insert({ project_id: created.id, category_id: buildingTypeCategoryId, is_primary: true })
      .then(({ error }: { error: unknown }) => {
        if (error) logger.error("Scrape category insert failed", { projectId: created.id }, error as Error)
      })
  }

  // 9. Insert extracted images as project_photos
  if (imageUrls.length > 0) {
    // Mirror the source images into Supabase Storage before persisting
    // the rows. Third-party CDNs (WordPress uploads, Squarespace,
    // Webflow, per-architect sites) rotate or delete paths without
    // warning — a hotlinked gallery breaks silently when that happens.
    // The mirror uses service-role for storage inserts (RLS on
    // project-photos gates on ownership), returns Supabase URLs for
    // photos it mirrored, and falls back to the original hotlink for
    // anything that failed to fetch/upload so we never lose a row.
    let finalUrls = imageUrls
    try {
      const { mirrorImagesToStorage } = await import("@/lib/mirror-images-to-storage")
      const svc = opts.service
      const mirror = await mirrorImagesToStorage(svc as any, created.id, imageUrls)
      finalUrls = mirror.urls
      console.log(
        `[scrape] Mirrored ${mirror.mirroredCount}/${imageUrls.length} images to Supabase Storage (${mirror.failedCount} kept as hotlinks)`,
      )
    } catch (err) {
      // Total failure of the mirror step keeps the fallback (imageUrls
      // as-is). Never let mirroring block an import.
      logger.warn("Scrape image mirror step failed — persisting hotlinks", {
        projectId: created.id,
        message: (err as Error)?.message ?? String(err),
      })
    }

    const photoRows = finalUrls.map((imgUrl, i) => ({
      project_id: created.id,
      url: imgUrl,
      is_primary: i === 0,
      order_index: i,
    }))
    const { data: insertedPhotosFromUserClient, error: photoError } = await supabase
      .from("project_photos")
      .insert(photoRows)
      .select("id, url, order_index")
    if (photoError) {
      logger.error("Scrape photo insert failed", { projectId: created.id }, photoError as Error)
    }

    // If RLS on project_photos depends on a relation whose policy is
    // currently broken (we've seen company_members hit "infinite
    // recursion" in production), the INSERT can succeed while the
    // returning SELECT silently strips the rows. That collapses
    // `insertedPhotos` to an empty array and the autoTag gate skips.
    // Re-fetch the just-inserted rows via service-role so the rest of
    // the pipeline (dimension probing + autoTag) has the IDs to work
    // with regardless of user-side RLS.
    let insertedPhotos = insertedPhotosFromUserClient
    if ((!insertedPhotos || insertedPhotos.length === 0) && !photoError) {
      const svc = opts.service
      const { data: refetched } = await svc
        .from("project_photos")
        .select("id, url, order_index")
        .eq("project_id", created.id)
        .order("order_index", { ascending: true })
      if (refetched && refetched.length > 0) {
        console.log(`[scrape] Post-insert SELECT returned empty (likely RLS) — refetched ${refetched.length} photos via service role`)
        insertedPhotos = refetched
      }
    }

    // 9b. Probe image dimensions (best-effort, non-blocking)
    if (insertedPhotos && insertedPhotos.length > 0) {
      try {
        const { probeMultipleImageDimensions } = await import("@/lib/image-dimensions")
        const urls = insertedPhotos.map((p: { url: string }) => p.url)
        const dims = await probeMultipleImageDimensions(urls)
        for (const photo of insertedPhotos) {
          const d = dims.get(photo.url)
          if (d) {
            await supabase
              .from("project_photos")
              .update({ width: d.width, height: d.height })
              .eq("id", photo.id)
          }
        }
        console.log(`[scrape] Probed dimensions for ${dims.size}/${insertedPhotos.length} photos`)
      } catch (err) {
        console.error("[scrape] Dimension probing failed:", err)
      }
    }

    // 10. Auto-tag photos with spaces using Claude vision (best-effort)
    // Always log the gate state so a silent skip in production is
    // diagnosable. The three conditions that govern entry: did the
    // post-insert SELECT return rows (RLS can drop them silently),
    // is the Anthropic key present in this runtime, and did Firecrawl
    // give us any images to tag in the first place.
    console.log(`[autoTag-gate] insertedPhotos=${insertedPhotos?.length ?? "null"} hasAnthropicKey=${!!process.env.ANTHROPIC_API_KEY} imageUrlsCount=${imageUrls.length}`)
    if (insertedPhotos && insertedPhotos.length > 0 && process.env.ANTHROPIC_API_KEY) {
      try {
        console.log(`[autoTag] Starting auto-tag for ${insertedPhotos.length} photos, project ${created.id}`)
        console.log(`[autoTag] Photo URLs:`, insertedPhotos.map((p: { url: string }) => p.url))
        await autoTagPhotosWithSpaces(supabase, created.id, insertedPhotos, sector)
        console.log(`[autoTag] Completed successfully`)
      } catch (err) {
        console.error(`[autoTag] Failed:`, err)
        logger.error("Auto-tag photos failed", { projectId: created.id }, err as Error)
        // Non-fatal — photos are still created, just untagged
      }
    }
  }

  // 11. Link project to company (so it appears in Listings)
  const owner = opts.owner
  if (owner) {
    const serviceClient = opts.service
    const { data: companyServices } = await serviceClient
      .from("companies")
      .select("primary_service_id, services_offered")
      .eq("id", owner.companyId)
      .maybeSingle()

    const serviceCategoryIds: string[] = []
    if (companyServices?.primary_service_id) {
      serviceCategoryIds.push(companyServices.primary_service_id)
    } else if (companyServices?.services_offered?.length) {
      serviceCategoryIds.push(companyServices.services_offered[0])
    }

    // Admin of achtergrond: het bedrijf als eigenaar, via de service-rol.
    // Eigen bedrijf: via het teamlid, met de gebruiker zelf (RLS).
    const row = owner.kind === "company"
      ? { project_id: created.id, company_id: owner.companyId, invited_email: "" }
      : { project_id: created.id, professional_id: owner.professionalId, company_id: owner.companyId, invited_email: owner.email }
    await (owner.kind === "company" ? serviceClient : supabase)
      .from("project_professionals")
      .insert({
        ...row,
        is_project_owner: true,
        status: "live_on_page",
        invited_service_category_ids: serviceCategoryIds.length > 0 ? serviceCategoryIds : null,
      } as any)
      .then(({ error }: { error: unknown }) => {
        if (error) logger.error("Scrape project_professionals insert failed", { projectId: created.id }, error as Error)
      })
  }

  // 12. De fotograaf van de pagina (best-effort): bestaande fotograaf op
  // Arco, anders via Google Places of alleen naam en website.
  if (extracted.photographer?.name) {
    try {
      const { creditPhotographerByName } = await import("@/lib/projects/photographer-credit")
      const { data: ownerCompany } = owner
        ? await opts.service.from("companies").select("name").eq("id", owner.companyId).maybeSingle()
        : { data: null }
      const res = await creditPhotographerByName(opts.service, created.id, {
        name: extracted.photographer.name,
        website: extracted.photographer.website,
        ownerCompanyName: ownerCompany?.name ?? null,
      })
      if ("error" in res) logger.warn("Photographer credit failed", { projectId: created.id, error: res.error })
    } catch (err) {
      logger.warn("Photographer credit failed", { projectId: created.id, message: (err as Error)?.message })
    }
  }

  // 13. Public: de plek op Google Places (best-effort) voor de verwijzing en
  // de website. Alleen bij een duidelijke naamovereenkomst.
  if (sector === "public" && extracted.venue_name) {
    try {
      const key = process.env.GOOGLE_MAPS_API_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
      if (key) {
        const norm = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
        const query = [extracted.venue_name, addressCity].filter(Boolean).join(" ")
        const search = await fetch(`https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(query)}&key=${key}`).then((r) => r.json())
        const want = norm(extracted.venue_name)
        const hit = Array.isArray(search?.results)
          ? search.results.find((r: any) => r?.name && (norm(r.name).includes(want) || want.includes(norm(r.name))))
          : null
        if (hit?.place_id) {
          const details = await fetch(`https://maps.googleapis.com/maps/api/place/details/json?place_id=${hit.place_id}&fields=website&key=${key}`).then((r) => r.json())
          await opts.service.from("projects").update({
            venue_place_id: hit.place_id,
            venue_website: details?.result?.website ?? null,
          }).eq("id", created.id)
        }
      }
    } catch (err) {
      logger.warn("Venue lookup failed", { projectId: created.id, message: (err as Error)?.message })
    }
  }

  // Background Dutch translation removed — extractWithClaude now
  // returns both EN and NL natively in one call and we persist both
  // into translations at insert time. regenerateDescription still
  // exists for re-runs / manual regeneration from the UI.

  return { projectId: created.id, title }
}

// ─── Auto-tag photos with spaces ─────────────────────────────────────────────

const RESIDENTIAL_SPACES_PROMPT = `exterior (outside view of building — facade, roof, entrance, driveway, aerial, twilight. DEFAULT for any outdoor photo showing a building), pool (swimming pool visible), garden (only plants/lawn, NO building visible), terrace (on a terrace/balcony/patio), living (living room, lounge, sitting area), kitchen (kitchen, pantry, dining connected to kitchen), bedroom (bedroom, walk-in closet), bathroom (bathroom, shower, toilet, sauna), home-office (study, workspace, library), hallway (entrance hall, corridor, staircase), other (last resort — indoor only)`
/** De twaalf ruimtes van arco public (migratie 383), in de afgesproken volgorde. */
const PUBLIC_SPACES_PROMPT = `exterior (outside view of the building — facade, entrance, signage, aerial. DEFAULT for any outdoor photo showing a building), lobby (lobby, reception, entrance hall, waiting area, corridor, staircase), restaurant (dining room, breakfast room, café seating), bar (bar counter, lounge), room (hotel room or suite, including its bathroom), shop-floor (sales floor, showroom, displays, fitting rooms), workspace (open office, desks, studio), meeting-room (meeting room, boardroom, auditorium, event space), wellness (spa, sauna, gym, swimming pool), garden (only plants/lawn, NO building visible), terrace (on a terrace, rooftop or patio), other (last resort — indoor only)`

async function autoTagPhotosWithSpaces(
  supabase: any,
  projectId: string,
  photos: { id: string; url: string; order_index: number }[],
  sector: ProjectSector = "residential",
) {
  const isPublic = sector === "public"
  const Anthropic = (await import("@anthropic-ai/sdk")).default
  const client = new Anthropic()

  // Filter out malformed URLs before tagging
  const validPhotos = photos.filter((p) => {
    try {
      const u = new URL(p.url)
      return u.protocol === "https:" || u.protocol === "http:"
    } catch { return false }
  })

  // Tag up to 40 photos per import. What actually keeps the request
  // inside Anthropic's ~32MB limit is the byte budget below, not the
  // count — a photo goes as-is when it is small and gets scaled to
  // 768px when it is not.
  const photosToTag = validPhotos.slice(0, 40)
  console.log(`[autoTag] Tagging ${photosToTag.length} of ${photos.length} photos (${photos.length - validPhotos.length} skipped as invalid)`)

  if (photosToTag.length === 0) return

  // Build image content blocks. A photo is scaled only when it has to
  // be: 768px on the long side is ample for Claude to classify a room,
  // and it cuts a 1-3MB photo to ~50-150KB. Scaling every photo was
  // simpler, but it meant decoding and re-encoding pictures that were
  // already small enough to send.
  // Uses jimp (pure-JS) rather than sharp because sharp's native libvips
  // binary doesn't survive Next 15's server-action webpack bundle on
  // either Vercel or localhost. Jimp is slower (~50-100ms per image vs
  // sharp's ~5-10ms) but autoTag is async relative to the user redirect,
  // so the added latency is invisible.
  const { Jimp } = await import("jimp")

  /** Media types Claude's vision API accepts as-is. */
  const CLAUDE_MEDIA = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"])
  /** What jimp 1.6 can actually decode. Notably NOT webp. */
  const JIMP_DECODABLE = new Set(["image/jpeg", "image/png", "image/gif", "image/bmp", "image/tiff"])
  /** A photo at or under this goes to the model untouched. 1.5 MB keeps
   *  86% of mirrored photos out of both the resizer and the quota. */
  const PASS_THROUGH_MAX_BYTES = 1_500_000
  /**
   * Ceiling on the bytes sent in one request, before base64.
   *
   * Anthropic caps a request near 32MB and base64 inflates by a third,
   * so ~18MB of image bytes is the most that fits with room for the
   * prompt. Forty photos that each squeak under the pass-through
   * threshold would be 60MB — the budget is what stops a photo-heavy
   * import from being rejected wholesale, by pushing the later photos
   * back through the resizer once the earlier ones have spent it.
   */
  const TOTAL_RAW_BUDGET = 18_000_000
  let rawBudgetUsed = 0

  const canPassThrough = (buf: Buffer | null, type: string | null): buf is Buffer =>
    Boolean(buf)
    && CLAUDE_MEDIA.has(type ?? "")
    && (buf as Buffer).length <= PASS_THROUGH_MAX_BYTES
    && rawBudgetUsed + (buf as Buffer).length <= TOTAL_RAW_BUDGET

  const imageBlocks: any[] = []
  for (const photo of photosToTag) {
    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 10000)

      // Our own Storage: take the ORIGINAL object, not a transform.
      //
      // This branch used to fetch every photo through
      // /render/image/public/ to get a resized JPEG. It worked, and it
      // was the single biggest consumer of the Storage Image
      // Transformations quota on the plan — 734 photos mirrored in a
      // month, each one billed as a transformed image, to produce
      // pictures no visitor ever sees. The quota sat at 409% of its
      // allowance with nothing rendering for a reader.
      //
      // The transform did two jobs. Both have cheaper answers:
      //
      //   RESIZING is only needed when an image is actually large. The
      //   median mirrored photo is 336 kB and 86% are under 1.5 MB —
      //   those go to the model untouched. Only the rest get scaled,
      //   and jimp does that locally.
      //
      //   TRANSCODING to JPEG was for webp, which jimp cannot decode.
      //   But Claude reads image/webp natively, so a webp under the
      //   threshold needs no conversion at all. What is left is a webp
      //   too big to send as-is — ten of them in thirty days — and that
      //   is the only case still worth a transformation.
      const storageMatch = photo.url.match(/^(https:\/\/[^/]+\/storage\/v1)\/object\/public\/(.+)$/)
      let sourceBuffer: Buffer | null = null
      let sourceType: string | null = null

      if (storageMatch) {
        const res = await fetch(photo.url, { signal: controller.signal })
        if (res.ok) {
          sourceBuffer = Buffer.from(await res.arrayBuffer())
          sourceType = (res.headers.get("content-type") ?? "").split(";")[0].trim() || null
        } else {
          console.log(`[autoTag] storage fetch failed for #${photo.order_index} (HTTP ${res.status})`)
        }

        // Too big to pass through AND in a format jimp cannot decode:
        // the one case the transform endpoint still earns its cost.
        if (sourceBuffer && !canPassThrough(sourceBuffer, sourceType) && !JIMP_DECODABLE.has(sourceType ?? "")) {
          const transformUrl = `${storageMatch[1]}/render/image/public/${storageMatch[2]}?width=768&height=1200&resize=contain&quality=75`
          const tRes = await fetch(transformUrl, { signal: controller.signal })
          if (tRes.ok && (tRes.headers.get("content-type") ?? "").includes("image/")) {
            sourceBuffer = Buffer.from(await tRes.arrayBuffer())
            sourceType = (tRes.headers.get("content-type") ?? "image/jpeg").split(";")[0].trim()
            console.log(`[autoTag] transformed #${photo.order_index} (${sourceType} too large for pass-through, not jimp-decodable)`)
          } else {
            console.log(`[autoTag] transform fetch failed for #${photo.order_index} (HTTP ${tRes.status})`)
          }
        }
      }

      if (!sourceBuffer) {
        // Some WordPress / CDN setups (jouwnest.nl etc.) return 403 to
        // requests without a Referer matching the photo's own origin —
        // hot-link protection. Setting Referer to the origin avoids this.
        const photoOrigin = (() => {
          try { return new URL(photo.url).origin + "/" } catch { return undefined }
        })()
        const imgRes = await fetch(photo.url, {
          signal: controller.signal,
          headers: {
            // Browser-style UA — bot UAs are sometimes blocked outright.
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
            ...(photoOrigin ? { Referer: photoOrigin } : {}),
            // webp is welcome here now: an external webp small enough to
            // pass through goes straight to the model. Only when it has
            // to be RESIZED does jimp's inability to decode it bite, and
            // an external photo has no transform endpoint to fall back
            // on — so jpeg/png still lead the negotiation.
            Accept: "image/jpeg,image/png,image/gif,image/bmp,image/tiff;q=0.9,image/webp;q=0.8,image/*;q=0.5",
          },
        })
        if (!imgRes.ok) {
          clearTimeout(timeout)
          console.log(`[autoTag] Failed to download photo #${photo.order_index}: HTTP ${imgRes.status} ${imgRes.statusText} (${photo.url})`)
          continue
        }
        sourceBuffer = Buffer.from(await imgRes.arrayBuffer())
        sourceType = (imgRes.headers.get("content-type") ?? "").split(";")[0].trim() || null
      }
      clearTimeout(timeout)

      // Small enough, and a format Claude reads: send the bytes as they
      // are. No decode, no re-encode, no transformation billed.
      if (canPassThrough(sourceBuffer, sourceType)) {
        rawBudgetUsed += sourceBuffer.length
        imageBlocks.push(
          { type: "image", source: { type: "base64", media_type: sourceType as string, data: sourceBuffer.toString("base64") } },
          { type: "text", text: `#${photo.order_index}` }
        )
        continue
      }

      let image
      try {
        image = await Jimp.read(sourceBuffer)
      } catch (decodeErr) {
        // Surface the actual reason (unknown MIME, corrupt bytes, etc.) —
        // previously this fell into the generic download-error catch and
        // read as "download failed" in logs, hiding a decode-side issue.
        console.log(`[autoTag] jimp could not decode photo #${photo.order_index} (content-type=${sourceType ?? "unknown"}):`, decodeErr instanceof Error ? decodeErr.message : decodeErr)
        continue
      }
      image.scaleToFit({ w: 768, h: 768 })
      const thumb = await image.getBuffer("image/jpeg", { quality: 75 })
      rawBudgetUsed += thumb.length
      const base64 = thumb.toString("base64")
      imageBlocks.push(
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64 } },
        { type: "text", text: `#${photo.order_index}` }
      )
    } catch (err) {
      console.log(`[autoTag] Failed to download photo #${photo.order_index}:`, err)
    }
  }

  if (imageBlocks.length === 0) {
    console.log(`[autoTag] No photos could be downloaded, skipping auto-tag`)
    return
  }

  console.log(`[autoTag] Calling Claude vision...`)
  const message = await client.messages.create({
    model: "claude-haiku-4-5",
    // Bumped from 2048: per-photo alt text (~15 words each, 40 photos)
    // rides in the same response as the space classifications.
    max_tokens: 4096,
    messages: [
      {
        role: "user",
        content: [
          ...imageBlocks,
          {
            type: "text",
            text: `Classify each photo into a space, write alt text for it, and determine overall project attributes.

Spaces: ${isPublic ? PUBLIC_SPACES_PROMPT : RESIDENTIAL_SPACES_PROMPT}

Rules: outdoor photo with building visible = always "exterior". Tag every photo. Never skip.

For each photo also write "alt": a concise Dutch image description (8-15 words) naming the room/space and the most distinctive visible materials or features, e.g. "Badkamer met travertijnen wastafel en eikenhouten kastenwand". Factual, no marketing language, never start with "Foto van" or "Afbeelding van".

Also determine: style (modern/contemporary/traditional/minimalist/industrial/scandinavian/mediterranean/rustic/mid-century-modern/bohemian/coastal/farmhouse/transitional/urban-modern/eclectic), scope (new-build/renovated/interior-designed), building_type (${isPublic ? PUBLIC_TYPE_SLUGS.join("/") : "villa/apartment/townhouse/bungalow/chalet/farm/extension"}). Always pick one for each.

${isPublic
  ? `For building_type, classify by what the place IS now: ${PUBLIC_TYPES.map((t) => `"${t.slug}" = ${t.covers}`).join("; ")}. Always pick the CLOSEST match from the list; there is no "other".`
  : `For building_type, classify by ARCHITECTURE not current use — a restaurant inside a converted villa is "villa"; a café in a row of townhouses is "townhouse"; a hotel in a former mansion is "villa". Always pick the CLOSEST match from the list — a detached family house is "villa", a penthouse or loft is "apartment"; there is no "other".`}

Also decide "feature": would a design magazine editor pick THIS project for the cover, over other professional work? true only for clearly exceptional projects — striking architecture or interiors AND magazine-grade photography AND rich, distinctive materialization. Competent professional work with good photos is the NORM on this platform, not featured. Default to false; at most 1 in 4 projects merits true.

Return ONLY this JSON:
{"photos":[{"index":0,"space":"exterior","alt":"Rietgedekte villa met houten gevelbekleding en brede oprit"}],"style":"modern","scope":"new-build","building_type":"villa","feature":false}`,
          },
        ],
      },
    ],
  })

  const responseText = message.content.find((b) => b.type === "text")?.text?.trim() ?? "{}"
  console.log(`[autoTag] Claude response:`, responseText.substring(0, 800))

  // Parse the JSON response — handle markdown code blocks
  let classifications: { index: number; space: string; alt?: string }[]
  let detectedStyle: string | null = null
  let detectedScope: string | null = null
  let detectedBuildingType: string | null = null
  let detectedFeature: boolean | null = null
  try {
    const cleaned = responseText.replace(/```json?\n?/g, "").replace(/```/g, "").trim()
    const parsed = JSON.parse(cleaned)
    // Support both old array format and new object format
    if (Array.isArray(parsed)) {
      classifications = parsed
    } else {
      classifications = parsed.photos ?? []
      detectedStyle = typeof parsed.style === "string" ? parsed.style.trim().toLowerCase() : null
      detectedScope = typeof parsed.scope === "string" ? parsed.scope.trim().toLowerCase() : null
      detectedBuildingType = typeof parsed.building_type === "string" ? parsed.building_type.trim().toLowerCase() : null
      detectedFeature = typeof parsed.feature === "boolean" ? parsed.feature : null
    }
    console.log(`[autoTag] Detected style: ${detectedStyle}, scope: ${detectedScope}, building_type: ${detectedBuildingType}, feature: ${detectedFeature}`)
  } catch {
    logger.error("Auto-tag: could not parse Claude response", { projectId, responseText })
    return
  }

  // Use service role client to bypass RLS for spaces and project_features
  const serviceSupabase = createServiceRoleSupabaseClient()

  // Featured decision from the same vision pass. Starred projects sort
  // above the fold on discover, home and hubs, so the tier must stay
  // selective — the prompt is calibrated to star roughly the top quarter.
  // Written only at import (fresh project), so a later admin override of
  // the star is never clobbered.
  if (detectedFeature !== null) {
    const { error: featureErr } = await serviceSupabase
      .from("projects")
      .update({ is_featured: detectedFeature })
      .eq("id", projectId)
    if (featureErr) {
      console.error(`[autoTag] Failed to write is_featured:`, featureErr)
    }
  }

  // Look up space IDs from the spaces table
  const { data: spaces, error: spacesError } = await serviceSupabase
    .from("spaces")
    .select("id, slug")
    .eq("is_active", true)
    // De ruimtes van de sector van het project (migratie 383).
    .in("sector" as never, isPublic ? ["public", "both"] : ["residential", "both"])

  console.log(`[autoTag] Spaces from DB:`, spaces?.length ?? 0, spaces?.map(s => s.slug), spacesError ? `Error: ${spacesError.message}` : "")
  if (!spaces || spaces.length === 0) return

  // Map from DB slugs to IDs
  const spaceMap = new Map(spaces.map((s) => [s.slug, s.id]))

  // Map from Claude's slugs to DB slugs (handle mismatches)
  const claudeToDbSlug: Record<string, string> = {
    "living-room": "living",
    "living_room": "living",
  }

  // Group photos by space slug. Claude vision occasionally returns
  // `"index"` as a quoted string instead of a number — coerce to Number
  // before the strict-equality lookup so neither shape silently
  // strands photos. Diagnostic logs flag the three drop reasons so a
  // production-only regression is obvious from the logs.
  let droppedNoPhotoMatch = 0
  let droppedNoSlugMatch = 0
  const photosBySpace = new Map<string, string[]>()
  for (const c of classifications) {
    const rawIndex = (c as any).index
    const idx = typeof rawIndex === "number" ? rawIndex : Number(rawIndex)
    const photo = Number.isFinite(idx)
      ? photos.find((p) => p.order_index === idx)
      : undefined
    if (!photo) { droppedNoPhotoMatch++; continue }
    // Resolve Claude's slug to a DB slug. Normalise common variants
    // (case, underscores) so a slightly-different shape from Claude
    // still matches the canonical SPACE_SLUGS in the DB.
    const rawSlug = typeof c.space === "string" ? c.space.trim().toLowerCase().replace(/_/g, "-") : ""
    const dbSlug = claudeToDbSlug[rawSlug] ?? rawSlug
    const finalSlug = spaceMap.has(dbSlug) ? dbSlug : null
    if (!finalSlug) { droppedNoSlugMatch++; continue }
    if (!photosBySpace.has(finalSlug)) photosBySpace.set(finalSlug, [])
    photosBySpace.get(finalSlug)!.push(photo.id)
  }

  // Per-photo alt text from the same vision pass — invisible to sighted
  // users (HTML alt attribute) but the main attribution signal for
  // Google Images and the description screen readers announce.
  const serviceForAlt = createServiceRoleSupabaseClient()
  let altWritten = 0
  for (const c of classifications) {
    const alt = typeof (c as any).alt === "string" ? (c as any).alt.trim().slice(0, 300) : ""
    if (!alt) continue
    const rawIndex = (c as any).index
    const idx = typeof rawIndex === "number" ? rawIndex : Number(rawIndex)
    const photo = Number.isFinite(idx) ? photos.find((p) => p.order_index === idx) : undefined
    if (!photo) continue
    const { error: altErr } = await serviceForAlt
      .from("project_photos")
      .update({ alt_text: alt })
      .eq("id", photo.id)
    if (!altErr) altWritten++
  }
  console.log(`[autoTag] alt text written for ${altWritten}/${classifications.length} photos`)
  console.log(`[autoTag] photosBySpace built: ${photosBySpace.size} slug(s), ${Array.from(photosBySpace.values()).reduce((n, v) => n + v.length, 0)} photo(s) linked. Drops: noPhotoMatch=${droppedNoPhotoMatch}, noSlugMatch=${droppedNoSlugMatch}. Classifications received: ${classifications.length}`)

  // Deelproject (projects.kind = 'partial'): de primaire ruimte is de
  // toegestane ruimte met de meeste foto's. De scope-detectie verderop
  // slaat een deelproject over; die kent geen Nieuwbouw of Renovatie.
  let projectKind: string = "project"
  {
    const srPartial = createServiceRoleSupabaseClient()
    const { data: projRow } = await srPartial.from("projects").select("kind, primary_space_id").eq("id", projectId).maybeSingle()
    projectKind = (projRow as { kind?: string | null } | null)?.kind ?? "project"
    if (projectKind === "partial" && !(projRow as { primary_space_id?: string | null } | null)?.primary_space_id) {
      const { data: ownerLink } = await srPartial
        .from("project_professionals")
        .select("company_id")
        .eq("project_id", projectId)
        .eq("is_project_owner", true)
        .not("company_id", "is", null)
        .limit(1)
        .maybeSingle()
      const ownerCompanyId = (ownerLink as { company_id?: string | null } | null)?.company_id ?? null
      if (ownerCompanyId) {
        const { getCompanyPublishOptions, pickPrimarySpace } = await import("@/lib/projects/publish-options")
        const options = await getCompanyPublishOptions(srPartial, ownerCompanyId)
        const counts = new Map<string, number>(Array.from(photosBySpace.entries()).map(([slug, ids]) => [slug, ids.length]))
        const pick = pickPrimarySpace(options, counts)
        if (pick) await srPartial.from("projects").update({ primary_space_id: pick.id }).eq("id", projectId)
        console.log(`[autoTag] partial project: primary space ${pick?.slug ?? "none"}`)
      }
    }
  }

  // Fetch existing project_features so we can reuse them instead of creating duplicates
  const { data: existingFeatures } = await serviceSupabase
    .from("project_features")
    .select("id, space_id, name, is_building_default")
    .eq("project_id", projectId)

  const existingBySpaceId = new Map<string, string>()
  const existingByName = new Map<string, string>()
  for (const f of existingFeatures ?? []) {
    if (f.space_id) existingBySpaceId.set(f.space_id, f.id)
    if (f.name) existingByName.set(f.name.toLowerCase(), f.id)
  }

  // Determine next order_index
  const maxExistingOrder = (existingFeatures ?? []).reduce(
    (max, f) => Math.max(max, (f as any).order_index ?? 0), 0
  )

  // Create or reuse project_features for each detected space and link photos
  console.log(`[autoTag] Linking ${photosBySpace.size} spaces:`, Array.from(photosBySpace.keys()))
  let featureOrder = maxExistingOrder + 1
  let tagged = 0
  for (const [spaceSlug, photoIds] of photosBySpace) {
    const spaceId = spaceMap.get(spaceSlug)
    if (!spaceId) {
      console.log(`[autoTag] No space ID for slug "${spaceSlug}", skipping`)
      continue
    }

    const spaceName = spaceSlug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())

    // Try to reuse an existing feature: match by space_id first, then by name
    let featureId = existingBySpaceId.get(spaceId)
      ?? existingByName.get(spaceName.toLowerCase())
      ?? null

    if (featureId) {
      // Update existing feature to set space_id if it was missing
      await serviceSupabase
        .from("project_features")
        .update({ space_id: spaceId })
        .eq("id", featureId)
      console.log(`[autoTag] Reusing existing feature "${spaceName}" (${featureId})`)
    } else {
      // Create a new feature
      const { data: feature, error: featureError } = await serviceSupabase
        .from("project_features")
        .insert({
          project_id: projectId,
          name: spaceName,
          space_id: spaceId,
          order_index: featureOrder++,
          is_highlighted: false,
          is_building_default: false,
        })
        .select("id")
        .single()

      if (featureError || !feature) {
        console.error(`[autoTag] Failed to create feature for "${spaceSlug}":`, featureError)
        continue
      }
      featureId = feature.id
      console.log(`[autoTag] Created new feature "${spaceName}" (${featureId})`)
    }

    // Link photos to this feature — update one at a time to avoid
    // "tuple already modified" error from the ensure_single_primary_photo trigger
    let linkedCount = 0
    for (const photoId of photoIds) {
      const { error: linkError } = await serviceSupabase
        .from("project_photos")
        .update({ feature_id: featureId })
        .eq("id", photoId)

      if (linkError) {
        console.error(`[autoTag] Failed to link photo ${photoId} to "${spaceSlug}":`, linkError)
      } else {
        linkedCount++
      }
    }
    tagged += linkedCount
    console.log(`[autoTag] Tagged ${linkedCount}/${photoIds.length} photos as "${spaceSlug}"`)
  }

  logger.info("Auto-tagged photos with spaces", {
    projectId,
    spacesDetected: photosBySpace.size,
    photosTagged: tagged,
  })

  // Save vision-detected style and scope as taxonomy selections (fills gaps from text extraction)
  const taxonomyInserts: { project_id: string; taxonomy_option_id: string }[] = []

  if (detectedStyle) {
    const { data: styleOpt } = await serviceSupabase
      .from("project_taxonomy_options")
      .select("id")
      .eq("slug", detectedStyle)
      .eq("taxonomy_type", "project_style")
      .maybeSingle()
    if (styleOpt) {
      // Check if style already set
      const { data: existing } = await serviceSupabase
        .from("project_taxonomy_selections")
        .select("id")
        .eq("project_id", projectId)
        .eq("taxonomy_option_id", styleOpt.id)
        .maybeSingle()
      if (!existing) {
        taxonomyInserts.push({ project_id: projectId, taxonomy_option_id: styleOpt.id })
      }
      // Also update projects.style_preferences if empty
      await serviceSupabase
        .from("projects")
        .update({ style_preferences: [styleOpt.id] })
        .eq("id", projectId)
        .is("style_preferences", null)
    }
  }

  if (detectedScope && projectKind !== "partial") {
    const scopeToSlug: Record<string, string> = {
      "new-build": "new-build",
      "new_build": "new-build",
      "renovated": "renovated",
      "renovation": "renovated",
      "interior-designed": "interior-designed",
      "interior_designed": "interior-designed",
      "interior design": "interior-designed",
    }
    const scopeSlug = scopeToSlug[detectedScope] ?? detectedScope
    const { data: scopeOpt } = await serviceSupabase
      .from("project_taxonomy_options")
      .select("id")
      .eq("slug", scopeSlug)
      .eq("taxonomy_type", "project_scope")
      .maybeSingle()
    if (scopeOpt) {
      const { data: existing } = await serviceSupabase
        .from("project_taxonomy_selections")
        .select("id")
        .eq("project_id", projectId)
        .eq("taxonomy_option_id", scopeOpt.id)
        .maybeSingle()
      if (!existing) {
        taxonomyInserts.push({ project_id: projectId, taxonomy_option_id: scopeOpt.id })
      }
      // Also update projects.project_type if empty. Canonicalise the
      // taxonomy slug then render the English display string (which is
      // what the DB and the rest of the app currently store).
      const { canonicalizeScope, translateScope } = await import("@/lib/project-translations")
      let canonicalSlug = canonicalizeScope(scopeSlug)
      // Alleen een scope die de eigenaar ziet (migratie 314).
      if (canonicalSlug) {
        const { data: ownerLink } = await serviceSupabase
          .from("project_professionals")
          .select("company_id")
          .eq("project_id", projectId)
          .eq("is_project_owner", true)
          .not("company_id", "is", null)
          .limit(1)
          .maybeSingle()
        const ownerId = (ownerLink as { company_id?: string | null } | null)?.company_id ?? null
        if (ownerId) {
          const { getCompanyPublishOptions } = await import("@/lib/projects/publish-options")
          const allowed = (await getCompanyPublishOptions(serviceSupabase, ownerId)).scopeSlugs as string[]
          if (!allowed.includes(canonicalSlug)) canonicalSlug = null
        }
      }
      if (canonicalSlug) await serviceSupabase
        .from("projects")
        .update({ project_type: canonicalSlug ? translateScope(canonicalSlug, "en") : null })
        .eq("id", projectId)
        .is("project_type", null)
    }
  }

  // Save building type to projects.building_type and category if empty
  if (detectedBuildingType) {
    // Mirrors the ACTIVE project-type taxonomy (categories where
    // category_type='Project', parent IS NULL, is_active) — same list the
    // scrape extraction enforces. "house"/"penthouse"/"other" were legacy
    // values outside the taxonomy that rendered as untranslatable "Anders"
    // in the Type field.
    const validTypes = isPublic ? PUBLIC_TYPE_SLUGS : RESIDENTIAL_TYPE_SLUGS
    if (validTypes.includes(detectedBuildingType)) {
      // Update projects.building_type if empty
      await serviceSupabase
        .from("projects")
        .update({ building_type: detectedBuildingType })
        .eq("id", projectId)
        .is("building_type", null)

      // Also set project_type_category_id if empty
      const { data: cat } = await serviceSupabase
        .from("categories")
        .select("id")
        .eq("slug", detectedBuildingType)
        .maybeSingle()
      if (cat) {
        await serviceSupabase
          .from("projects")
          .update({ project_type_category_id: cat.id })
          .eq("id", projectId)
          .is("project_type_category_id", null)
      }
      console.log(`[autoTag] Set building_type: ${detectedBuildingType}`)
    }
  }

  if (taxonomyInserts.length > 0) {
    const { error: taxError } = await serviceSupabase
      .from("project_taxonomy_selections")
      .insert(taxonomyInserts)
    if (taxError) {
      console.error(`[autoTag] Failed to save taxonomy selections:`, taxError)
    } else {
      console.log(`[autoTag] Saved ${taxonomyInserts.length} taxonomy selections (style/scope/type)`)
    }
  }
}

