/**
 * Lokale ronde van de collectiepijplijn: `pnpm pipeline:local`.
 *
 * Voor merken en bedrijven die onze server weren (brands.fetch_local,
 * migratie 379; companies.fetch_local, migratie 380): hun taken
 * (state.runLocal) slaat de cron op Vercel over; dit script voert ze vanaf
 * deze machine uit, elke minuut een ronde, tot er geen lokale taak meer
 * open staat. Leest de sleutels uit .env.local.
 */
import fs from "node:fs"

for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const i = line.indexOf("=")
  if (i > 0 && !line.trim().startsWith("#")) process.env[line.slice(0, i).trim()] ??= line.slice(i + 1).trim().replace(/^["']|["']$/g, "")
}
process.env.LOCAL_PIPELINE = "1"

const { createClient } = await import("@supabase/supabase-js")
const { tickCollectionJobs } = await import("../lib/collections/pipeline.ts")
const { tickCompanyProjectJobs } = await import("../lib/company-projects/pipeline.ts")
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) as any

type Open = { id: string; kind: string; stage: string; progress_done: number; progress_total: number; name: string }
const openLocal = async (): Promise<Open[]> => {
  const [{ data: brandJobs }, { data: companyJobs }] = await Promise.all([
    sb.from("brand_collection_jobs").select("id, kind, stage, progress_done, progress_total, brands(name)")
      .not("stage", "in", "(done,error)").eq("state->>runLocal", "true"),
    sb.from("company_project_jobs").select("id, kind, stage, progress_done, progress_total, companies(name)")
      .not("stage", "in", "(done,error)").eq("state->>runLocal", "true"),
  ])
  return [
    ...((brandJobs ?? []) as any[]).map((j) => ({ ...j, name: j.brands?.name ?? "?" })),
    ...((companyJobs ?? []) as any[]).map((j) => ({ ...j, name: j.companies?.name ?? "?" })),
  ]
}

for (let round = 1; round <= 120; round++) {
  const open = await openLocal()
  if (open.length === 0) { console.log(round === 1 ? "Geen lokale taken open." : "Klaar: geen lokale taken meer open."); break }
  console.log(`${new Date().toLocaleTimeString("nl-NL")} ronde ${round}: ${open.map((j) => `${j.name} ${j.kind} ${j.stage} ${j.progress_done}/${j.progress_total}`).join(" · ")}`)
  await tickCollectionJobs(sb)
  await tickCompanyProjectJobs(sb)
  await new Promise((r) => setTimeout(r, 60_000))
}
