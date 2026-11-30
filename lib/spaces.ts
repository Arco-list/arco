import { PUBLIC_SPACE_ORDER } from "@/lib/sector"

/**
 * Canonical list of spaces (rooms/zones) for tagging project photos.
 * Single source of truth — used by photo tour, discover filters, and API auto-tagging.
 */

export const SPACE_SLUGS = [
  "exterior",
  "living",
  "kitchen",
  "bedroom",
  "bathroom",
  "home-office",
  "hallway",
  "garden",
  "garden-house",
  "pool",
  "wellness",
  "terrace",
  "other",
] as const

export type SpaceSlug = (typeof SPACE_SLUGS)[number]

interface Space {
  slug: SpaceSlug
  name: string
  iconKey: string
}

export const SPACES: Space[] = [
  { slug: "exterior",    name: "Exterior",    iconKey: "exterior" },
  { slug: "living", name: "Living",      iconKey: "living_room" },
  { slug: "kitchen",     name: "Kitchen",     iconKey: "kitchen" },
  { slug: "bedroom",     name: "Bedroom",     iconKey: "bedroom" },
  { slug: "bathroom",    name: "Bathroom",    iconKey: "bathroom" },
  { slug: "home-office", name: "Home Office", iconKey: "office" },
  { slug: "hallway",     name: "Hallway",     iconKey: "hallway" },
  { slug: "garden",      name: "Garden",      iconKey: "garden" },
  { slug: "garden-house", name: "Garden house", iconKey: "garden_house" },
  { slug: "pool",        name: "Pool",        iconKey: "pool" },
  { slug: "wellness",    name: "Wellness",    iconKey: "wellness" },
  { slug: "terrace",     name: "Terrace",     iconKey: "terrace" },
  { slug: "other",       name: "Other",       iconKey: "other" },
]


/**
 * De volgorde van de ruimtes in de fototour, per sector: wonen volgens
 * SPACE_SLUGS, public volgens PUBLIC_SPACE_ORDER (gebouw, de ruimtes van de
 * zes types, buiten). "other" altijd achteraan.
 */
export function spaceOrderFor(sector: string | null | undefined): string[] {
  if (sector === "public") return [...PUBLIC_SPACE_ORDER, "other"]
  return [...SPACE_SLUGS]
}
