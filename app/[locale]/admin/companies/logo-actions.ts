"use server"

import { revalidatePath } from "next/cache"
import { createServerActionSupabaseClient, createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { isAdminUser } from "@/lib/auth-utils"
import { storeRemoteImage } from "@/lib/collections/shared"
import { findLogoCandidates, type LogoCandidate } from "@/lib/brands/find-logo"

/**
 * Het logo van een bedrijf van zijn eigen website: dezelfde zoektocht als
 * bij merken (lib/brands/find-logo, admin/brands/logo-actions), opgeslagen
 * als companies.logo_url. Elk logo een eigen bestandsnaam, zodat een oud
 * logo niet in de cache blijft hangen.
 */

async function requireAdmin(): Promise<{ ok: true } | { error: string }> {
  const supabase = await createServerActionSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "You must be signed in." }
  const { data: profile } = await supabase.from("profiles").select("user_types, admin_role").eq("id", user.id).maybeSingle()
  if (!isAdminUser(profile?.user_types, profile?.admin_role)) return { error: "Admin access required." }
  return { ok: true }
}

const websiteOf = (c: { website: string | null; domain: string | null }) => {
  if (c.website) return /^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`
  return c.domain ? `https://${c.domain.replace(/^https?:\/\//i, "").split("/")[0]}/` : null
}

export async function findCompanyLogoCandidates(companyId: string): Promise<{ candidates: LogoCandidate[] } | { error: string }> {
  const guard = await requireAdmin()
  if ("error" in guard) return guard
  const sb = createServiceRoleSupabaseClient() as any
  const { data: company } = await sb.from("companies").select("website, domain").eq("id", companyId).maybeSingle()
  const site = company ? websiteOf(company) : null
  if (!site) return { error: "This company has no website." }
  return { candidates: await findLogoCandidates(site) }
}

export async function setCompanyLogoFromCandidate(companyId: string, candidate: Pick<LogoCandidate, "url" | "svg">): Promise<{ url: string } | { error: string }> {
  const guard = await requireAdmin()
  if ("error" in guard) return guard
  const sb = createServiceRoleSupabaseClient() as any
  const name = `logo-${Date.now()}`
  let url: string | null = null
  if (candidate.svg) {
    const path = `companies/${companyId}/${name}.svg`
    const { error } = await sb.storage.from("company-assets").upload(path, Buffer.from(candidate.svg, "utf8"), { cacheControl: "3600", upsert: true, contentType: "image/svg+xml" })
    if (!error) url = sb.storage.from("company-assets").getPublicUrl(path).data?.publicUrl ?? null
  } else if (candidate.url) {
    url = await storeRemoteImage(sb, candidate.url, `companies/${companyId}`, name)
  }
  if (!url) return { error: "Could not save this logo — try another one or upload it." }
  await sb.from("companies").update({ logo_url: url }).eq("id", companyId)
  // De logo's staan ook in de overzichten (mv_professional_summary).
  try { await sb.rpc("refresh_all_materialized_views") } catch { /* de volgende verversing pakt het op */ }
  revalidatePath("/admin/companies")
  return { url }
}
