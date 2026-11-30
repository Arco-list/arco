"use server"

import { revalidatePath } from "next/cache"
import { createServerActionSupabaseClient, createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { isAdminUser } from "@/lib/auth-utils"
import { logger } from "@/lib/logger"
import { linkPhotographerToProject, type PhotographerLookupInput } from "@/lib/projects/photographer-credit"

export type { PhotographerLookupInput }

/**
 * Photographer credit on a project.
 *
 * Project owners (and admins) can credit a photographer via Google Places
 * lookup on the project edit page. Different from the standard professional
 * invite flow because:
 *   • No email — photographers are credited from public listings, not invited
 *     to log in. Their `invited_email` defaults to '' (no drip enqueue).
 *   • Single category locked to "photographer" (audience=pro). Company
 *     `audience` is set automatically by the categories.audience trigger.
 *   • status is set to live_on_page so the photographer surfaces in the
 *     specs bar immediately. Their company stays `unclaimed` until the
 *     photographer claims it via /businesses/professionals.
 *
 * Idempotent on (google_place_id, domain) — running the action twice for
 * the same place returns the existing company row.
 */

export type AddPhotographerResult = {
  success: boolean
  companyId?: string
  error?: string
}

export async function addPhotographerToProject(
  projectId: string,
  input: PhotographerLookupInput,
): Promise<AddPhotographerResult> {
  if (!projectId) return { success: false, error: "Missing project id" }
  if (!input?.name?.trim()) return { success: false, error: "Photographer name is required" }

  const supabase = await createServerActionSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }

  // Authorisation: must be the project's client_id, or an admin.
  const [{ data: project }, { data: profile }] = await Promise.all([
    supabase.from("projects").select("id, client_id").eq("id", projectId).maybeSingle(),
    supabase.from("profiles").select("user_types, admin_role").eq("id", user.id).maybeSingle(),
  ])
  if (!project) return { success: false, error: "Project not found" }
  const isAdmin = isAdminUser(profile?.user_types, profile?.admin_role)
  if (project.client_id !== user.id && !isAdmin) {
    return { success: false, error: "Not authorised to edit this project" }
  }

  const serviceSupabase = createServiceRoleSupabaseClient()
  const res = await linkPhotographerToProject(serviceSupabase, projectId, input)
  if ("error" in res) return { success: false, error: res.error }
  const companyId = res.companyId

  revalidatePath(`/dashboard/edit/${projectId}`)
  // Project slug cache will refresh next request — don't strictly need to
  // revalidate /projects/[slug] here since the photographer query runs on
  // each request anyway.
  return { success: true, companyId }
}

/**
 * Remove the photographer credit from a project. Does not delete the
 * underlying company (other projects may credit it).
 */
export async function removePhotographerFromProject(
  projectId: string,
): Promise<{ success: boolean; error?: string }> {
  if (!projectId) return { success: false, error: "Missing project id" }

  const supabase = await createServerActionSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }

  const [{ data: project }, { data: profile }] = await Promise.all([
    supabase.from("projects").select("id, client_id").eq("id", projectId).maybeSingle(),
    supabase.from("profiles").select("user_types, admin_role").eq("id", user.id).maybeSingle(),
  ])
  if (!project) return { success: false, error: "Project not found" }
  const isAdmin = isAdminUser(profile?.user_types, profile?.admin_role)
  if (project.client_id !== user.id && !isAdmin) {
    return { success: false, error: "Not authorised to edit this project" }
  }

  const serviceSupabase = createServiceRoleSupabaseClient()

  // Find the photographer credit on this project (audience=pro company).
  const { data: credit } = await serviceSupabase
    .from("project_professionals")
    .select("id, companies!inner(audience)")
    .eq("project_id", projectId)
    .eq("companies.audience", "pro")
    .maybeSingle()

  if (!credit) return { success: true } // already gone

  const { error: deleteError } = await serviceSupabase
    .from("project_professionals")
    .delete()
    .eq("id", (credit as any).id)

  if (deleteError) {
    return { success: false, error: deleteError.message }
  }

  revalidatePath(`/dashboard/edit/${projectId}`)
  return { success: true }
}

