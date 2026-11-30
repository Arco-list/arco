/**
 * Eenmalig (migratie 388): foto of render voor de kandidaten die al
 * geïnventariseerd waren vóór de stap checking_images bestond. Dient één
 * batch in en wacht tot hij klaar is.
 *   npx tsx --conditions=react-server --tsconfig tsconfig.json scripts/check-candidate-imagery.mts
 */
import fs from "node:fs"

for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const i = line.indexOf("=")
  if (i > 0 && !line.trim().startsWith("#")) process.env[line.slice(0, i).trim()] ??= line.slice(i + 1).trim().replace(/^["']|["']$/g, "")
}
const { createClient } = await import("@supabase/supabase-js")
const { submitImageryBatch, applyImageryBatch } = await import("../lib/company-projects/pipeline.ts")
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) as any

const batchId = process.argv[2] ?? await submitImageryBatch(sb, null)
if (!batchId) { console.log("Niets te bekijken."); process.exit(0) }
console.log("batch", batchId)
for (;;) {
  if (await applyImageryBatch(sb, batchId)) break
  await new Promise((r) => setTimeout(r, 20_000))
}
const { data } = await sb.from("company_project_candidates").select("imagery").not("imagery", "is", null)
const counts: Record<string, number> = {}
for (const r of (data ?? []) as Array<{ imagery: string }>) counts[r.imagery] = (counts[r.imagery] ?? 0) + 1
console.log(counts)
