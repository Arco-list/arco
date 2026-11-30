/**
 * Buitenlandse high-end bureaus in Sales zetten, om te beoordelen voor
 * showcase. Leest een JSON-lijst (name, website, city, country,
 * discipline, email, projects_url, why) en maakt per bureau:
 *
 *   - een bedrijf: status `added`, source `admin` — bewust niet `manual`,
 *     want `added` + `manual` telt als showcase in aanbouw (regel 3b in
 *     lib/sales/showcase-evidence.ts). Showcasen doe je zelf met
 *     Promote to showcase.
 *   - een contact (prospect) op het gepubliceerde studio-adres: source
 *     `manual`, sequence `not_started`. De automatische vrijgave
 *     (release-outreach-batch) pakt alleen apollo/arco, dus hier gaat
 *     niets vanzelf de deur uit — de reeksen zijn bovendien Nederlands.
 *
 * Bestaat het domein al, dan wordt het overgeslagen. Draaien:
 *   npx tsx --conditions=react-server --tsconfig tsconfig.json scripts/import-foreign-prospects.mts <lijst.json> [--dry]
 */
import fs from "node:fs"

for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const i = line.indexOf("=")
  if (i > 0 && !line.trim().startsWith("#")) process.env[line.slice(0, i).trim()] ??= line.slice(i + 1).trim().replace(/^["']|["']$/g, "")
}

const { createClient } = await import("@supabase/supabase-js")
const { geocodeCompanyLocation } = await import("../lib/geocode-company.ts")
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) as any

const [file, ...flags] = process.argv.slice(2)
const dry = flags.includes("--dry")
if (!file) { console.error("Gebruik: … import-foreign-prospects.mts <lijst.json> [--dry]"); process.exit(1) }

type Firm = { name: string; website: string; city: string | null; country: string; discipline: string; email: string | null; projects_url?: string | null; why?: string | null; check?: { email?: string } }
const firms = JSON.parse(fs.readFileSync(file, "utf8")) as Firm[]

const SERVICE: Record<string, string> = {
  architect: "04e8476f-6cef-4036-9671-32e498b8b315",
  interior_designer: "18b8eb0f-ba7d-4ad8-897f-642d7259d954",
}
const domainOf = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase() } catch { return null }
}
const slugify = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

const result = { created: 0, withContact: 0, skippedExisting: [] as string[], skippedInvalid: [] as string[], errors: [] as string[] }

for (const f of firms) {
  const domain = domainOf(f.website)
  const service = SERVICE[f.discipline]
  if (!f.name?.trim() || !domain || !service) { result.skippedInvalid.push(f.name ?? "(naamloos)"); continue }

  const { data: existing } = await sb.from("companies").select("id, name").ilike("domain", domain).maybeSingle()
  if (existing) { result.skippedExisting.push(`${f.name} (al als ${existing.name})`); continue }

  const email = f.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) ? f.email.trim().toLowerCase() : null
  if (dry) { console.log(`[dry] ${f.country} · ${f.discipline} · ${f.name} · ${domain} · ${email ?? "geen e-mail"}`); continue }

  const base = slugify(f.name)
  const { data: taken } = await sb.from("companies").select("slug").like("slug", `${base}%`)
  const takenSet = new Set(((taken ?? []) as Array<{ slug: string }>).map((r) => r.slug))
  let slug = base
  for (let n = 2; takenSet.has(slug); n++) slug = `${base}-${n}`

  const geo = await geocodeCompanyLocation({ address: null, city: f.city, country: f.country }).catch(() => null)
  const { data: company, error } = await sb.from("companies").insert({
    name: f.name.trim(),
    owner_id: null,
    website: f.website,
    domain,
    email,
    city: f.city,
    country: f.country,
    latitude: geo?.latitude ?? null,
    longitude: geo?.longitude ?? null,
    primary_service_id: service,
    services_offered: [service],
    is_verified: false,
    status: "added",
    source: "admin",
    slug,
  }).select("id").single()
  if (error || !company) { result.errors.push(`${f.name}: ${error?.message ?? "insert mislukt"}`); continue }
  result.created++

  if (email) {
    // Hetzelfde adres al ergens in de funnel: niet nog een keer.
    const { data: dup } = await sb.from("prospects").select("id").ilike("email", email).limit(1)
    if (!dup?.length) {
      const { error: pErr } = await sb.from("prospects").insert({
        email,
        contact_name: null,
        company_name: f.name.trim(),
        city: f.city,
        country: f.country,
        website: f.website,
        company_id: company.id,
        source: "manual",
        notes: [
          // check.email = not_found: het adres staat niet in de HTML van de
          // site (vaak een JavaScript-site) — eerst zelf nakijken.
          f.check?.email === "not_found" ? "⚠ Adres niet automatisch op de site bevestigd — controleer vóór contact." : null,
          `High-end ${f.discipline === "architect" ? "architect" : "interior designer"}${f.why ? ` — ${f.why}` : ""}`,
          f.projects_url ? `Projecten: ${f.projects_url}` : null,
        ].filter(Boolean).join("\n"),
      })
      if (pErr) result.errors.push(`${f.name} (contact): ${pErr.message}`)
      else result.withContact++
    }
  }
}

console.log(JSON.stringify(result, null, 2))
