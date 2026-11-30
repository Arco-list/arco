import "server-only"

import { Firecrawl } from "@mendable/firecrawl-js"
import { revalidatePath as nextRevalidate } from "next/cache"

import { logger } from "@/lib/logger"
import { expandPages, pageLinks, readBatch, siteUrls, submitBatch } from "@/lib/collections/pipeline"
import { fetchPage } from "@/lib/collections/fetch-page"
import { absoluteHttpUrl, pageMainImage, storeRemoteImage, stripWww } from "@/lib/collections/shared"
import { importProjectFromUrl } from "@/lib/projects/import-from-url"
import { PUBLIC_TYPE_SLUGS } from "@/lib/sector"
import { MAX_PORTFOLIO_PAGES, MAX_PROJECTS, PROJECT_KINDS, imageryRequest, pickProjectPagesRequest, projectOverviewRequest, type OverviewProject, type PickedProjects } from "@/lib/company-projects/prompts"

/**
 * Projecten van een bedrijf, op de achtergrond (migratie 380), zoals de
 * collecties van een merk (lib/collections/pipeline).
 *
 * Inventariseren (kind "inventory"):
 *   queued          site in kaart (Firecrawl map) → batch: portfolio- en projectpagina's
 *   picking_pages   wacht op die batch
 *   fetching_pages  portfoliopagina's ophalen → batch per ronde
 *   reading_pages   wacht; daarna de gevonden projecten als kandidaten
 *   storing_images  het beeld van elke kandidaat naar onze opslag (zonder
 *                   beeld op het overzicht: de og:image van de projectpagina)
 *   checking_images batch: is elk beeld een foto of een render (migratie 388)
 *   done
 *
 * Importeren (kind "import"): de gekozen kandidaten (state.items) één voor
 * één door de gewone projectimport, als concept ("In progress") met het
 * bedrijf als eigenaar.
 */

const TIME_BUDGET_MS = 230_000
/** Een import duurt (Firecrawl, Claude, foto's spiegelen, ruimtes taggen)
 *  zo'n één à twee minuten: alleen beginnen als er nog zoveel tijd is. */
const IMPORT_HEADROOM_MS = 120_000

type Job = {
  id: string
  company_id: string
  kind: "inventory" | "import"
  stage: string
  progress_done: number
  progress_total: number
  state: any
  firecrawl_credits: number
  requested_by: string | null
}
type Company = { id: string; name: string; domain: string | null; website: string | null; country: string | null; fetch_local: boolean }

function revalidatePath(path: string) {
  try { nextRevalidate(path) } catch { /* buiten Next */ }
}

async function save(sb: any, job: Job, patch: Partial<Job> & { error?: string | null; finished_at?: string | null }) {
  Object.assign(job, patch)
  await sb.from("company_project_jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", job.id)
}

function companyOrigin(c: Company): string | null {
  const raw = c.website || (c.domain ? `https://${c.domain.replace(/^https?:\/\//i, "").split("/")[0]}/` : null)
  if (!raw) return null
  try { const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); return `${u.protocol}//${u.host}/` } catch { return null }
}

/** Zoals projects.source_url (de import): kleine letters, zonder slash aan het eind. */
export const normalizeSourceUrl = (u: string) => {
  try { return new URL(u).toString().replace(/\/+$/, "").toLowerCase() } catch { return u.replace(/\/+$/, "").toLowerCase() }
}
const cleanTitle = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 140)

// ── Foto of render (migratie 388) ─────────────────────────────────────

/** Een batch voor de kandidaten van een bedrijf (of alle, zonder bedrijf) met een beeld dat nog niet bekeken is. */
export async function submitImageryBatch(sb: any, companyId: string | null): Promise<string | null> {
  let q = sb.from("company_project_candidates").select("id, image_url")
    .not("image_url", "is", null).is("imagery", null).limit(2000)
  if (companyId) q = q.eq("company_id", companyId)
  const { data } = await q
  const rows = (data ?? []) as Array<{ id: string; image_url: string }>
  if (rows.length === 0) return null
  const requests: ReturnType<typeof imageryRequest>[] = []
  for (let i = 0; i < rows.length; i += 8) {
    await Promise.all(rows.slice(i, i + 8).map(async (r) => {
      const image = await imageForClaude(r.image_url)
      if (image) requests.push(imageryRequest(r.id, image))
      // Niet op te halen of geen bruikbaar formaat: niet te zeggen.
      else await sb.from("company_project_candidates").update({ imagery: "unknown" }).eq("id", r.id)
    }))
  }
  return requests.length > 0 ? submitBatch(requests) : null
}

const CLAUDE_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"]

/** Het beeld als base64 voor de batch; null als het niet lukt of te groot is (> 4,5 MB). */
async function imageForClaude(url: string): Promise<{ mediaType: string; data: string } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) return null
    const mediaType = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase().replace("image/jpg", "image/jpeg")
    if (!CLAUDE_IMAGE_TYPES.includes(mediaType)) return null
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 4_500_000) return null
    return { mediaType, data: buf.toString("base64") }
  } catch {
    return null
  }
}

/** De uitkomsten wegschrijven; false zolang de batch nog loopt. */
export async function applyImageryBatch(sb: any, batchId: string | null | undefined): Promise<boolean> {
  if (!batchId) return true
  const res = await readBatch(batchId)
  if (!res) return false
  for (const [id, data] of res.entries()) {
    const v = data?.imagery
    const imagery = v === "photo" || v === "render" ? v : "unknown"
    await sb.from("company_project_candidates").update({ imagery }).eq("id", id)
  }
  return true
}

// ── Inventariseren ─────────────────────────────────────────────────────

async function stepInventory(sb: any, job: Job, company: Company, deadline: number): Promise<void> {
  const st = job.state ?? {}
  const origin = companyOrigin(company)

  for (let guard = 0; guard < 6 && Date.now() < deadline; guard++) {
    if (job.stage === "queued") {
      st.projectPages = []
      if (st.pageUrl) {
        st.pages = [st.pageUrl]
      } else {
        if (!origin) return save(sb, job, { stage: "error", error: "This company has no website.", finished_at: new Date().toISOString() })
        // De links op de homepage vooraan (het menu: "Projecten"), de map
        // van Firecrawl vult aan met de projectpagina's uit de sitemap.
        const homeLinks = await pageLinks(origin)
        let mapLinks: Array<{ url: string; title?: string }> = []
        const key = process.env.FIRECRAWL_API_KEY
        if (key) {
          try {
            const map = await new Firecrawl({ apiKey: key }).map(origin, { limit: 3000, sitemap: "include", ignoreQueryParameters: true })
            job.firecrawl_credits += 1
            mapLinks = (map?.links ?? []) as Array<{ url: string; title?: string }>
          } catch (err) {
            logger.warn("Company project map failed", { companyId: company.id, message: (err as Error)?.message })
          }
        }
        const urls = siteUrls([...homeLinks.filter((l) => !l.rel), ...mapLinks], origin)
        if (urls.length > 3) {
          st.batch = await submitBatch([pickProjectPagesRequest("pick", company.name, origin, urls)])
          await save(sb, job, { stage: "picking_pages", state: st, firecrawl_credits: job.firecrawl_credits, progress_done: 0, progress_total: 0 })
          continue
        }
        st.pages = [origin]
      }
      st.fetched = 0; st.batches = []; st.pageByRequest = {}
      await save(sb, job, { stage: "fetching_pages", state: st, firecrawl_credits: job.firecrawl_credits, progress_done: 0, progress_total: st.pages.length })
      continue
    }

    if (job.stage === "picking_pages") {
      const res = await readBatch(st.batch)
      if (!res) return
      const picked = (res.get("pick") ?? { overview_pages: [], project_pages: [] }) as PickedProjects
      const abs = (u: string) => (origin ? absoluteHttpUrl(u, origin) : null)
      const overview = Array.from(new Set((picked.overview_pages ?? []).map(abs).filter((u): u is string => Boolean(u))))
      st.projectPages = (picked.project_pages ?? [])
        .map((p) => ({ url: abs(p.url), title: cleanTitle(p.title ?? ""), kind: p.kind ?? null, country: p.country ?? null }))
        .filter((p) => p.url && p.title)
        .slice(0, MAX_PROJECTS)
      // Volgende pagina's van een portfolio dat doorbladert (/page/2/).
      const key = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").toLowerCase()
      const seen = new Set<string>()
      const expanded = origin && overview.length ? await expandPages(overview, origin) : overview
      st.pages = expanded.filter((u) => !seen.has(key(u)) && (seen.add(key(u)), true)).slice(0, MAX_PORTFOLIO_PAGES)
      // Geen portfolio en geen projectpagina's herkend: de homepage dan.
      if (st.pages.length === 0 && st.projectPages.length === 0 && origin) st.pages = [origin]
      st.fetched = 0; st.batches = []; st.pageByRequest = {}
      await save(sb, job, { stage: "fetching_pages", state: st, progress_done: 0, progress_total: st.pages.length })
      continue
    }

    if (job.stage === "fetching_pages") {
      const requests = []
      while (st.fetched < st.pages.length && Date.now() < deadline - 30_000) {
        const i = st.fetched
        const page = await fetchPage(st.pages[i], { maxChars: 120_000, render: Boolean(st.render) })
        if (page?.via === "firecrawl") job.firecrawl_credits += 1
        if (page) {
          const id = `o${i}`
          st.pageByRequest[id] = page.url
          requests.push(projectOverviewRequest(id, company.name, page.url, page.text, page.images))
        }
        st.fetched = i + 1
      }
      const batchId = await submitBatch(requests)
      if (batchId) st.batches.push(batchId)
      const finished = st.fetched >= st.pages.length
      if (finished && st.batches.length === 0 && (st.projectPages ?? []).length === 0) {
        return save(sb, job, { stage: "error", error: "None of the company's pages could be read.", state: st, firecrawl_credits: job.firecrawl_credits, finished_at: new Date().toISOString() })
      }
      await save(sb, job, { stage: finished ? "reading_pages" : "fetching_pages", state: st, firecrawl_credits: job.firecrawl_credits, progress_done: st.fetched })
      if (!finished) return
      continue
    }

    if (job.stage === "reading_pages") {
      const found: Array<{ project: OverviewProject; pageUrl: string | null }> = []
      for (const id of (st.batches ?? []) as string[]) {
        const res = await readBatch(id)
        if (!res) return
        for (const [customId, data] of Array.from(res.entries()).sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)))) {
          const pageUrl = st.pageByRequest[customId] ?? origin
          for (const p of ((data?.projects ?? []) as OverviewProject[])) found.push({ project: p, pageUrl })
        }
      }
      // Projectpagina's uit de sitemap die op geen overzicht stonden.
      for (const p of (st.projectPages ?? []) as Array<{ url: string; title: string; kind?: OverviewProject["kind"]; country?: string | null }>) {
        found.push({ project: { title: p.title, url: p.url, image_url: null, location: null, kind: p.kind ?? null, country: p.country ?? null }, pageUrl: null })
      }
      const added = await insertCandidates(sb, company, found)
      const { count } = await sb.from("company_project_candidates").select("id", { count: "exact", head: true })
        .eq("company_id", company.id).eq("status", "found").is("image_url", null)
      st.found = added; st.failedImages = []
      await save(sb, job, { stage: "storing_images", state: st, progress_done: 0, progress_total: count ?? 0 })
      continue
    }

    if (job.stage === "storing_images") {
      const failed = new Set<string>(st.failedImages ?? [])
      const { data } = await sb.from("company_project_candidates").select("id, url, source_image_url")
        .eq("company_id", company.id).eq("status", "found").is("image_url", null).limit(200)
      const todo = ((data ?? []) as Array<{ id: string; url: string; source_image_url: string | null }>).filter((c) => !failed.has(c.id))
      let done = job.progress_done
      for (let i = 0; i < todo.length && Date.now() < deadline - 20_000; i += 6) {
        await Promise.all(todo.slice(i, i + 6).map(async (c) => {
          // Geen beeld op het overzicht: de deelafbeelding van de projectpagina.
          const src = c.source_image_url ?? await pageMainImage(c.url)
          const stored = src ? await storeRemoteImage(sb, src, `company-candidates/${company.id}`) : null
          if (stored) { await sb.from("company_project_candidates").update({ image_url: stored, source_image_url: src }).eq("id", c.id); done++ }
          else failed.add(c.id)
        }))
      }
      st.failedImages = Array.from(failed)
      const { count: left } = await sb.from("company_project_candidates").select("id", { count: "exact", head: true })
        .eq("company_id", company.id).eq("status", "found").is("image_url", null)
      if ((left ?? 0) - failed.size > 0) return save(sb, job, { state: st, progress_done: done })
      // Foto of render: één batch voor alle beelden die nog niet bekeken zijn.
      const batchId = await submitImageryBatch(sb, company.id)
      if (batchId) {
        st.imageryBatch = batchId
        await save(sb, job, { stage: "checking_images", state: st, progress_done: job.progress_total })
        continue
      }
      await save(sb, job, { stage: "done", state: st, progress_done: job.progress_total, finished_at: new Date().toISOString() })
      revalidatePath("/admin/companies")
      return
    }

    if (job.stage === "checking_images") {
      const ready = await applyImageryBatch(sb, st.imageryBatch)
      if (!ready) return
      await save(sb, job, { stage: "done", state: st, finished_at: new Date().toISOString() })
      revalidatePath("/admin/companies")
      return
    }
    return
  }
}

/**
 * Gevonden projecten als kandidaten. Wat het bedrijf al heeft (zelfde
 * bronpagina, of zelfde titel) staat er meteen als geïmporteerd bij.
 */
async function insertCandidates(sb: any, company: Company, found: Array<{ project: OverviewProject; pageUrl: string | null }>): Promise<number> {
  const host = (() => { const o = companyOrigin(company); return o ? stripWww(new URL(o).hostname) : null })()
  const { data: links } = await sb.from("project_professionals").select("project_id").eq("company_id", company.id)
  const projectIds = Array.from(new Set(((links ?? []) as Array<{ project_id: string }>).map((l) => l.project_id)))
  const existingByUrl = new Map<string, string>()
  const existingByTitle = new Map<string, string>()
  for (let i = 0; i < projectIds.length; i += 200) {
    const { data: projects } = await sb.from("projects").select("id, title, source_url").in("id", projectIds.slice(i, i + 200))
    for (const p of (projects ?? []) as Array<{ id: string; title: string | null; source_url: string | null }>) {
      if (p.source_url) existingByUrl.set(normalizeSourceUrl(p.source_url), p.id)
      if (p.title) existingByTitle.set(p.title.trim().toLowerCase(), p.id)
    }
  }
  const { data: cands } = await sb.from("company_project_candidates").select("id, url, image_url, source_image_url, location, kind, country").eq("company_id", company.id)
  const candByUrl = new Map(((cands ?? []) as Array<any>).map((c) => [normalizeSourceUrl(c.url), c]))

  const seen = new Set<string>()
  const rows: any[] = []
  for (const { project, pageUrl } of found) {
    const title = cleanTitle(project.title ?? "")
    const url = absoluteHttpUrl(project.url, pageUrl ?? companyOrigin(company) ?? "https://example.com/")
    if (!title || !url) continue
    // Alleen pagina's op de eigen site: een link naar een fotograaf of
    // tijdschrift is geen project van dit bedrijf.
    try { if (host && stripWww(new URL(url).hostname) !== host) continue } catch { continue }
    const key = normalizeSourceUrl(url)
    if (seen.has(key)) continue
    seen.add(key)
    const img = pageUrl ? absoluteHttpUrl(project.image_url, pageUrl) : null
    const kind = project.kind && (PROJECT_KINDS as readonly string[]).includes(project.kind) ? project.kind : null
    const country = typeof project.country === "string" && /^[a-z]{2}$/i.test(project.country.trim()) ? project.country.trim().toUpperCase() : null
    const existing = candByUrl.get(key)
    if (existing) {
      const patch: Record<string, unknown> = {}
      if (!existing.source_image_url && img) patch.source_image_url = img
      if (!existing.location && project.location) patch.location = project.location
      // Het soort van een overzicht (met beeld en tekst) wint van dat uit de sitemap.
      if (kind && (!existing.kind || pageUrl)) patch.kind = kind
      if (country && (!existing.country || pageUrl)) patch.country = country
      if (Object.keys(patch).length) await sb.from("company_project_candidates").update(patch).eq("id", existing.id)
      continue
    }
    const projectId = existingByUrl.get(key) ?? existingByTitle.get(title.toLowerCase()) ?? null
    rows.push({
      company_id: company.id, title, url, source_page_url: pageUrl, location: project.location?.trim() || null,
      source_image_url: img, kind, country, status: projectId ? "imported" : "found", project_id: projectId,
    })
  }
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from("company_project_candidates").insert(rows.slice(i, i + 200))
    if (error) logger.error("Company project candidate insert failed", { companyId: company.id }, error as any)
  }
  return rows.length
}

// ── Gekozen projecten importeren ───────────────────────────────────────

const DUTCH_COUNTRIES = /^(nl|nld|netherlands|the netherlands|nederland|be|bel|belgium|belgië|belgie)$/i

async function stepImport(sb: any, job: Job, company: Company, deadline: number): Promise<void> {
  const st = job.state ?? {}
  const ids = (st.items ?? []) as string[]
  if (!job.requested_by) return save(sb, job, { stage: "error", error: "No admin on this import.", finished_at: new Date().toISOString() })
  if (job.stage === "queued") await save(sb, job, { stage: "working", progress_total: ids.length })

  while (Date.now() < deadline - IMPORT_HEADROOM_MS) {
    const { data: next } = await sb.from("company_project_candidates").select("id, url, title, kind, country")
      .in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]).eq("status", "chosen").order("created_at").limit(1).maybeSingle()
    if (!next) break
    let url: URL
    try { url = new URL(next.url) } catch {
      await sb.from("company_project_candidates").update({ status: "failed", error: "Invalid URL." }).eq("id", next.id)
      continue
    }
    // Een fout in één project houdt de rest niet op: dat project mislukt.
    const res = await importProjectFromUrl({
      supabase: sb, service: sb, url,
      actorUserId: job.requested_by,
      owner: { kind: "company", companyId: company.id },
      localeName: DUTCH_COUNTRIES.test((company.country ?? "").trim()) ? "Dutch" : "English",
      // De soort uit de inventarisatie bepaalt de sector (arco of arco
      // public); bij "other" of onbekend beslist de extractie zelf.
      sector: next.kind === "residential" ? "residential" : PUBLIC_TYPE_SLUGS.includes(next.kind) ? "public" : undefined,
      typeHint: PUBLIC_TYPE_SLUGS.includes(next.kind) ? next.kind : null,
      countryHint: next.country ?? null,
    }).catch((err: unknown) => {
      logger.error("Company project import failed", { candidateId: next.id }, err as Error)
      return { error: err instanceof Error ? err.message : String(err) } as const
    })
    if ("error" in res) {
      // De site weert de server: deze en volgende taken lokaal (zoals bij merken).
      if ("code" in res && res.code === "blocked" && process.env.LOCAL_PIPELINE !== "1") {
        await sb.from("companies").update({ fetch_local: true }).eq("id", company.id)
        st.runLocal = true
        await save(sb, job, { state: st })
        return
      }
      await sb.from("company_project_candidates").update({ status: "failed", error: res.error.slice(0, 300) }).eq("id", next.id)
    } else {
      await sb.from("company_project_candidates").update({ status: "imported", project_id: res.projectId, error: null }).eq("id", next.id)
    }
    const { count } = await sb.from("company_project_candidates").select("id", { count: "exact", head: true })
      .in("id", ids).in("status", ["imported", "failed"])
    await save(sb, job, { progress_done: count ?? job.progress_done + 1 })
    revalidatePath("/dashboard/company")
  }

  const { count: open } = await sb.from("company_project_candidates").select("id", { count: "exact", head: true })
    .in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]).eq("status", "chosen")
  if ((open ?? 0) === 0) {
    await save(sb, job, { stage: "done", progress_done: job.progress_total, finished_at: new Date().toISOString() })
    revalidatePath("/admin/companies")
    revalidatePath("/admin/projects")
  }
}

// ── De ronde ───────────────────────────────────────────────────────────

export async function tickCompanyProjectJobs(sb: any): Promise<Array<{ id: string; kind: string; stage: string; error?: string }>> {
  const deadline = Date.now() + TIME_BUDGET_MS
  const { data: rows } = await sb.from("company_project_jobs")
    .select("id, company_id, kind, stage, progress_done, progress_total, state, firecrawl_credits, requested_by")
    .not("stage", "in", "(done,error)")
    .order("updated_at", { ascending: true })
    .limit(25)
  const local = process.env.LOCAL_PIPELINE === "1"
  const jobs = ((rows ?? []) as Job[]).filter((j) => Boolean(j.state?.runLocal) === local)
  const report: Array<{ id: string; kind: string; stage: string; error?: string }> = []
  for (const job of jobs) {
    if (Date.now() > deadline - 30_000) break
    const now = new Date().toISOString()
    const { data: claimed } = await sb.from("company_project_jobs")
      .update({ locked_until: new Date(Date.now() + 6 * 60_000).toISOString() })
      .eq("id", job.id).or(`locked_until.is.null,locked_until.lt.${now}`)
      .select("id")
    if (!claimed?.length) continue
    try {
      const { data: company } = await sb.from("companies").select("id, name, domain, website, country, fetch_local").eq("id", job.company_id).maybeSingle()
      if (!company) { await save(sb, job, { stage: "error", error: "Company not found.", finished_at: now }); continue }
      if (!local && company.fetch_local) {
        await sb.from("company_project_jobs").update({ state: { ...(job.state ?? {}), runLocal: true } }).eq("id", job.id)
        report.push({ id: job.id, kind: job.kind, stage: "waiting_local" })
        continue
      }
      if (job.kind === "inventory") await stepInventory(sb, job, company, deadline)
      else await stepImport(sb, job, company, deadline)
      report.push({ id: job.id, kind: job.kind, stage: job.stage })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      logger.error("Company project job step failed", { jobId: job.id, stage: job.stage }, err as Error)
      const attempts = (job.state?.attempts ?? 0) + 1
      if (attempts >= 5) await save(sb, job, { stage: "error", error: message.slice(0, 500), finished_at: new Date().toISOString() })
      else await save(sb, job, { state: { ...job.state, attempts } })
      report.push({ id: job.id, kind: job.kind, stage: job.stage, error: message })
    } finally {
      await sb.from("company_project_jobs").update({ locked_until: null }).eq("id", job.id)
    }
  }
  return report
}
