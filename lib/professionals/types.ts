import type { LocationRecord } from "@/lib/locations/types"
/**
 * Professional card data for display in listings and galleries.
 * Note: This type uses the company as the primary identifier since professionals
 * are displayed through their company profiles.
 */
export type ProfessionalCard = {
  /** Company ID - used as the primary identifier for routing (same as companyId) */
  id: string
  /** Company slug for URL-friendly routing */
  slug: string
  /** Company ID - identifies which company this professional belongs to */
  companyId: string
  /** Professional profile ID - the unique professional record ID */
  professionalId: string
  name: string
  profession: string
  /** categories.slug of the primary service. `profession` is a localised
   *  label and cannot be used to look up an icon; this can. */
  primaryServiceSlug?: string | null
  location: string
  image: string
  logoUrl: string | null
  specialties: string[]
  isVerified: boolean
  /** Featured tier flag (admin-curated star) — drives the admin-only star on cards */
  isFeatured?: boolean
  domain?: string | null
  latitude?: number | null
  longitude?: number | null
  /** Service/category UUIDs for client-side filtering */
  specialtyIds?: string[]
  /** Parent category UUIDs for client-side filtering */
  specialtyParentIds?: string[]
  /** Lowercase city for client-side location filtering */
  city?: string | null
}

export type ProfessionalGalleryImage = {
  id: string
  url: string
  altText: string | null
  isCover: boolean
}

export type ProfessionalSocialLink = {
  platform: string
  url: string
}

export type ProfessionalProjectSummary = {
  id: string
  title: string
  slug: string | null
  location: string | null
  image: string | null
  likesCount: number | null
  projectYear: number | null
  stylePreferences: string[] | null
  projectType: string | null
  /** Wonen of arco public (migratie 384); de bedrijfspagina toont pillen
   *  zodra een bedrijf allebei heeft. */
  sector: "residential" | "public"
}

/** Een merk dat het bedrijf voert (company_brands, migratie 297). */
export type ProfessionalBrand = {
  id: string
  slug: string
  name: string
  logoUrl: string | null
  isOfficialDealer: boolean
  /** Hoofdcategorieën (Verlichting, Meubels…), voor de filterpills. */
  categoryIds: string[]
  /** Beeld voor de merkkaart: de hero van een collectie (uitgelicht eerst). */
  imageUrl?: string | null
}

export type ProfessionalDetail = {
  id: string
  slug: string
  name: string
  title: string
  description: string | null
  bio: string | null
  location: string | null
  specialties: string[]
  services: string[]
  languages: string[]
  yearsExperience: number | null
  hourlyRateDisplay: string | null
  isVerified: boolean
  isAvailable: boolean
  portfolioUrl: string | null
  profile: {
    firstName: string | null
    lastName: string | null
    avatarUrl: string | null
    joinedAt: string | null
  }
  company: {
    id: string
    name: string
    description: string | null
    logoUrl: string | null
    email: string | null
    phone: string | null
    website: string | null
    domain: string | null
    address: string | null
    /** Google-vermelding van het kantoor; de Locatie-cel linkt ernaar. */
    googlePlaceId: string | null
    city: string | null
    country: string | null
    primaryService: string | null
  /** categories.slug of the primary service — drives the icon fallback. */
  primaryServiceSlug?: string | null
    services: string[]
    languages: string[]
    certificates: string[]
    teamSizeMin: number | null
    teamSizeMax: number | null
    foundedYear: number | null
    status: string | null
  }
  gallery: ProfessionalGalleryImage[]
  socialLinks: ProfessionalSocialLink[]
  projects: ProfessionalProjectSummary[]
  /** Merken die het bedrijf voert, op volgorde. */
  brands: ProfessionalBrand[]
  /** De hoofdcategorieën waarin de merken van het bedrijf vallen. */
  brandCategories: Array<{ id: string; name: string; nameNl: string | null }>
  /** Showrooms, winkels en andere vestigingen (locations). */
  locations: LocationRecord[]
}
