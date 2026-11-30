"use client"

/**
 * Shared client-side Google Places address resolution.
 *
 * One rule platform-wide: every location in the system comes from
 * Places — free text never enters `companies.address`. This module is
 * the single resolver behind that rule, used by the claim funnel and
 * company edit alike.
 *
 * It exists because the inline version in company-edit only requested
 * formatted_address + address_components and persisted address/city/
 * country — dropping place_id, state_region and coordinates on every
 * edit. That is why all nine companies credited on Hedendaags carry a
 * place_id (from import) but NULL latitude/longitude.
 *
 * Assumes the Maps JS script from app/[locale]/layout.tsx is present.
 */

export type AddressPrediction = {
  placeId: string
  description: string
  mainText: string
  secondaryText: string
}

export type ResolvedAddress = {
  /** Full formatted address — what we store in companies.address. */
  formattedAddress: string
  /** Street + number, for display contexts that strip postcode/country. */
  streetAddress: string
  city: string | null
  /** Kept for invoices; the company page never shows it. */
  postalCode: string | null
  stateRegion: string | null
  country: string | null
  /** ISO 3166-1 alpha-2 ("NL", "AE"): projects.country_code (migratie 385). */
  countryCode: string | null
  placeId: string
  latitude: number | null
  longitude: number | null
}

/* eslint-disable @typescript-eslint/no-explicit-any */
let autocompleteService: any = null

async function placesLib(): Promise<any | null> {
  // The layout loads the Maps JS async; a caller that fires on mount
  // (e.g. the claim funnel rehydrating a pick after a locale switch)
  // runs before the script lands. Wait for it instead of failing.
  const deadline = Date.now() + 8000
  while (!(window as any).google?.maps?.importLibrary) {
    if (Date.now() > deadline) return null
    await new Promise((r) => setTimeout(r, 150))
  }
  return (window as any).google.maps.importLibrary("places")
}

/** Debounce-free prediction fetch — callers own their debounce. */
/**
 * @param country Optional ISO 3166-1 alpha-2 code ("nl", "be") to
 *   restrict results to. Where a form already asks which country an
 *   address is in, the answer should narrow the search — otherwise
 *   "Kerkstraat 1" offers a street in every country that has one.
 */
export async function searchAddressPredictions(
  query: string,
  country?: string,
): Promise<AddressPrediction[]> {
  const q = query.trim()
  if (q.length < 2) return []
  try {
    if (!autocompleteService) {
      const lib = await placesLib()
      if (!lib?.AutocompleteService) return []
      autocompleteService = new lib.AutocompleteService()
    }
    const predictions = await new Promise<any[]>((resolve) => {
      autocompleteService.getPlacePredictions(
        {
          input: q,
          types: ["address"],
          ...(country ? { componentRestrictions: { country: country.toLowerCase() } } : {}),
        },
        (preds: any, status: string) => resolve(status === "OK" && preds ? preds : []),
      )
    })
    return predictions.slice(0, 5).map((p: any) => ({
      placeId: p.place_id,
      description: p.description ?? "",
      mainText: p.structured_formatting?.main_text ?? "",
      secondaryText: p.structured_formatting?.secondary_text ?? "",
    }))
  } catch {
    return []
  }
}

/** Resolve a picked prediction to the complete location record. */
export async function resolveAddressDetails(placeId: string): Promise<ResolvedAddress | null> {
  try {
    const lib = await placesLib()
    if (!lib?.PlacesService) return null
    const service = new lib.PlacesService(document.createElement("div"))
    const place = await new Promise<any>((resolve, reject) => {
      service.getDetails(
        { placeId, fields: ["formatted_address", "address_components", "geometry", "place_id"] },
        (p: any, status: string) => (status === "OK" && p ? resolve(p) : reject(new Error(status))),
      )
    })

    let city: string | null = null
    let postalCode: string | null = null
    let stateRegion: string | null = null
    let country: string | null = null
    let countryCode: string | null = null
    let street = ""
    let streetNumber = ""
    for (const comp of place.address_components ?? []) {
      if (comp.types.includes("locality")) city = comp.long_name
      if (comp.types.includes("postal_code")) postalCode = comp.long_name
      if (comp.types.includes("administrative_area_level_1")) stateRegion = comp.long_name
      if (comp.types.includes("country")) { country = comp.long_name; countryCode = typeof comp.short_name === "string" ? comp.short_name : null }
      if (comp.types.includes("route")) street = comp.long_name
      if (comp.types.includes("street_number")) streetNumber = comp.long_name
    }

    const loc = place.geometry?.location
    return {
      formattedAddress: place.formatted_address ?? [street, streetNumber].filter(Boolean).join(" "),
      streetAddress: [street, streetNumber].filter(Boolean).join(" "),
      postalCode,
      city,
      stateRegion,
      country,
      countryCode,
      placeId: place.place_id ?? placeId,
      latitude: typeof loc?.lat === "function" ? loc.lat() : null,
      longitude: typeof loc?.lng === "function" ? loc.lng() : null,
    }
  } catch {
    return null
  }
}

// ─── Establishment (company) lookup ────────────────────────────────────────
// The platform claim funnel's company search. Same library, different
// prediction type: establishments, not addresses.

export type EstablishmentPrediction = {
  placeId: string
  name: string
  city: string | null
}

export type ResolvedEstablishment = {
  name: string
  placeId: string
  formattedAddress: string | null
  city: string | null
  country: string | null
  /** ISO-code van het land (NL, BE, …). */
  countryCode: string | null
  stateRegion: string | null
  phone: string | null
  website: string | null
  domain: string | null
  editorialSummary: string | null
  googleTypes: string[] | null
  /** Openingstijden per dag, één regel per dag ("maandag: 09:00–17:30"),
   *  in de taal van het Maps-script. Null als Google ze niet heeft. */
  openingHours: string | null
  latitude: number | null
  longitude: number | null
}

export async function searchEstablishmentPredictions(query: string, opts: { worldwide?: boolean } = {}): Promise<EstablishmentPrediction[]> {
  const q = query.trim()
  if (q.length < 2) return []
  try {
    if (!autocompleteService) {
      const lib = await placesLib()
      if (!lib?.AutocompleteService) return []
      autocompleteService = new lib.AutocompleteService()
    }
    const predictions = await new Promise<any[]>((resolve) => {
      autocompleteService.getPlacePredictions(
        // Standaard Nederland; worldwide voor de plek van een public project
        // (een hotel in Lissabon).
        opts.worldwide
          ? { input: q, types: ["establishment"] }
          : { input: q, types: ["establishment"], componentRestrictions: { country: "nl" } },
        (preds: any, status: string) => resolve(status === "OK" && preds ? preds : []),
      )
    })
    return predictions.slice(0, 5).map((p: any) => ({
      placeId: p.place_id,
      name: p.structured_formatting?.main_text ?? p.description ?? "",
      city: (() => {
        const parts = (p.structured_formatting?.secondary_text ?? "").split(",").map((s: string) => s.trim())
        return parts.length >= 2 ? parts[parts.length - 2] : parts[0] || null
      })(),
    }))
  } catch {
    return []
  }
}

/** Alle vestigingen van een bedrijf op Google Maps, op naam: een
 *  tekstzoekopdracht geeft tot 20 plekken, waar de autocomplete er 5
 *  geeft. Voor het showroomformulier, dat de locaties van een bedrijf
 *  of merk meteen aanbiedt om te kiezen. */
export type EstablishmentResult = EstablishmentPrediction & { address: string | null }

export async function searchEstablishmentsByName(query: string, region = "nl"): Promise<EstablishmentResult[]> {
  const q = query.trim()
  if (q.length < 2) return []
  try {
    const lib = await placesLib()
    if (!lib?.PlacesService) return []
    const service = new lib.PlacesService(document.createElement("div"))
    const results = await new Promise<any[]>((resolve) => {
      service.textSearch({ query: q, region }, (res: any, status: string) => resolve(status === "OK" && res ? res : []))
    })
    return results.slice(0, 20).map((r: any) => {
      const address: string | null = r.formatted_address ?? null
      const parts = (address ?? "").split(",").map((x: string) => x.trim()).filter(Boolean)
      // "Straat 1, 1234 AB Plaats, Nederland" → "Plaats"
      const cityPart = parts.length >= 2 ? parts[parts.length - 2] : parts[0] ?? ""
      return {
        placeId: r.place_id,
        name: r.name ?? "",
        city: cityPart.replace(/^\d{4}\s?[A-Z]{2}\s+/, "") || null,
        address,
      }
    }).filter((r) => r.placeId)
  } catch {
    return []
  }
}

/** Full business record for a picked establishment — the create-company
 *  modal's getDetails call, shared. */
export async function resolveEstablishmentDetails(placeId: string): Promise<ResolvedEstablishment | null> {
  try {
    const lib = await placesLib()
    if (!lib?.PlacesService) return null
    const service = new lib.PlacesService(document.createElement("div"))
    const getOnce = () =>
      new Promise<any>((resolve, reject) => {
        service.getDetails(
          {
            placeId,
            fields: ["name", "place_id", "formatted_address", "address_components", "formatted_phone_number", "website", "editorial_summary", "types", "geometry", "opening_hours"],
          },
          (p: any, status: string) => (status === "OK" && p ? resolve(p) : reject(new Error(status))),
        )
      })
    let place: any
    try {
      place = await getOnce()
    } catch (first) {
      // Transient statuses (OVER_QUERY_LIMIT, UNKNOWN_ERROR) often pass
      // on a second attempt; log the status so a persistent failure is
      // diagnosable from the console instead of a silent null.
      console.warn("places details retry after:", first)
      await new Promise((r) => setTimeout(r, 400))
      place = await getOnce()
    }

    let city = ""
    let country = ""
    let countryCode = ""
    let stateRegion = ""
    for (const comp of place.address_components ?? []) {
      if (comp.types.includes("locality")) city = comp.long_name
      if (comp.types.includes("country")) { country = comp.long_name; countryCode = comp.short_name ?? "" }
      if (comp.types.includes("administrative_area_level_1")) stateRegion = comp.long_name
    }
    const website: string | null = place.website ?? null
    let domain: string | null = null
    if (website) {
      try { domain = new URL(website).hostname.replace(/^www\./, "") } catch { domain = null }
    }

    return {
      name: place.name ?? "",
      placeId: place.place_id ?? placeId,
      formattedAddress: place.formatted_address ?? null,
      city: city || null,
      country: country || null,
      countryCode: countryCode || null,
      stateRegion: stateRegion || null,
      phone: place.formatted_phone_number ?? null,
      website,
      domain,
      editorialSummary: place.editorial_summary?.text ?? null,
      googleTypes: place.types ?? null,
      openingHours: Array.isArray(place.opening_hours?.weekday_text) && place.opening_hours.weekday_text.length > 0
        ? place.opening_hours.weekday_text.join("\n")
        : null,
      latitude: typeof place.geometry?.location?.lat === "function" ? place.geometry.location.lat() : null,
      longitude: typeof place.geometry?.location?.lng === "function" ? place.geometry.location.lng() : null,
    }
  } catch (err) {
    console.warn("places details failed:", err)
    return null
  }
}
