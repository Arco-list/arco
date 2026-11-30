import "server-only"

import { notFound } from "next/navigation"

import { createServerSupabaseClient, createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { isAdminUser } from "@/lib/auth-utils"
import { PUBLIC_SPACE_ORDER, PUBLIC_TYPE_SLUGS, PUBLIC_TYPES } from "@/lib/sector"
import type { PublicProject, PublicType } from "@/components/public/public-discover"

/**
 * De gedeelde data van Arco Public (/public en /public/projects). Zolang
 * Arco Public niet open is, zijn de pagina's alleen voor admins: iedereen
 * anders krijgt een 404, en de pagina's staan op noindex.
 */
export async function requirePublicAdmin(): Promise<void> {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()
  const { data: profile } = await supabase.from("profiles").select("user_types, admin_role").eq("id", user.id).maybeSingle()
  if (!isAdminUser(profile?.user_types, profile?.admin_role)) notFound()
}

export type PublicProjectRow = PublicProject & {
  featured: boolean
  status: string
  createdAt: string | null
}

export type PublicData = {
  projects: PublicProjectRow[]
  types: Array<PublicType & { image: string | null }>
  typeLabel: Map<string, string>
  liveCount: number
  draftCount: number
}

/**
 * De public projecten met hun type, plaats en foto. `includeDrafts`: ook de
 * projecten in bewerking, voor het voorbeeld van de homepage zolang er
 * niets live staat.
 */
export async function loadPublicData(locale: string, opts: { includeDrafts?: boolean } = {}): Promise<PublicData> {
  const nl = locale === "nl"
  const svc = createServiceRoleSupabaseClient() as any
  const statuses = opts.includeDrafts ? ["published", "draft", "in_progress"] : ["published"]
  const [{ data: rows }, { data: typeRows }, { count: draftCount }] = await Promise.all([
    svc.from("project_documents")
      .select("id, slug, title, translations, primary_photo_url, building_type, primary_category_slug, venue_name, address_city, location, country_code, is_featured, status, created_at")
      .eq("sector", "public").in("status", statuses)
      .order("is_featured", { ascending: false }).order("created_at", { ascending: false })
      .limit(500),
    svc.from("categories").select("slug, name, name_nl, image_url").eq("sector", "public").eq("is_active", true).order("sort_order"),
    svc.from("projects").select("id", { count: "exact", head: true }).eq("sector", "public").in("status", ["draft", "in_progress"]),
  ])

  const typeMeta = new Map<string, { label: string; image: string | null }>(
    ((typeRows ?? []) as Array<{ slug: string; name: string; name_nl: string | null; image_url: string | null }>)
      .map((r) => [r.slug, { label: (nl ? r.name_nl : null) ?? r.name, image: r.image_url ?? null }]),
  )
  const typeLabel = new Map(Array.from(typeMeta.entries()).map(([k, v]) => [k, v.label]))
  const countryName = (code: string) => {
    try { return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code } catch { return code }
  }
  const projects: PublicProjectRow[] = ((rows ?? []) as any[]).map((r) => {
    // Het type: building_type (de import) of de hoofdcategorie (gekozen in
    // de editor, die alleen project_type_category_id zet).
    const type = [r.building_type, r.primary_category_slug].find((v) => v && PUBLIC_TYPE_SLUGS.includes(v)) ?? null
    const title = (r.translations?.[locale]?.title as string | undefined) || r.title
    // De naam van de plek vóór de plaats (migratie 390).
    const place = [r.venue_name, r.address_city ?? r.location, r.country_code && r.country_code !== "NL" ? countryName(r.country_code) : null].filter(Boolean).join(", ")
    return {
      id: r.id,
      slug: r.slug ?? null,
      title: title ?? "Project",
      image: r.primary_photo_url ?? null,
      type,
      projectType: type ? typeLabel.get(type) ?? null : null,
      location: place || null,
      sector: "public",
      featured: Boolean(r.is_featured),
      status: r.status,
      createdAt: r.created_at ?? null,
    }
  })
  const types = PUBLIC_TYPES.map((pt) => {
    const ofType = projects.filter((p) => p.type === pt.slug)
    return {
      slug: pt.slug,
      label: typeLabel.get(pt.slug) ?? pt.slug,
      count: ofType.length,
      // De afbeelding van het type (admin/categories), anders de foto van
      // het eerste project van dat type.
      image: typeMeta.get(pt.slug)?.image ?? ofType.find((p) => p.image)?.image ?? null,
    }
  })
  const liveCount = projects.filter((p) => p.status === "published").length
  return { projects, types, typeLabel, liveCount, draftCount: draftCount ?? 0 }
}

/** Ruimtes van Arco Public met een foto: de eigen afbeelding of een getagde foto uit een public project. */
export async function loadPublicSpaces(locale: string, projectIds: string[]): Promise<Array<{ slug: string; image: string | null }>> {
  const svc = createServiceRoleSupabaseClient() as any
  const { data: spaceRows } = await svc.from("spaces").select("id, slug, image_url").in("sector", ["public", "both"]).eq("is_active", true)
  const spaces = ((spaceRows ?? []) as Array<{ id: string; slug: string; image_url: string | null }>)
    .filter((s) => PUBLIC_SPACE_ORDER.includes(s.slug))
    .sort((a, b) => PUBLIC_SPACE_ORDER.indexOf(a.slug) - PUBLIC_SPACE_ORDER.indexOf(b.slug))
  const photoBySpace = new Map<string, string>()
  if (projectIds.length > 0) {
    const { data: features } = await svc.from("project_features")
      .select("space_id, project_photos!project_photos_feature_id_fkey(url, is_primary, order_index)")
      .in("project_id", projectIds).not("space_id", "is", null)
    for (const f of (features ?? []) as any[]) {
      if (photoBySpace.has(f.space_id)) continue
      const photo = [...(f.project_photos ?? [])]
        .filter((p: any) => p.url)
        .sort((a: any, b: any) => Number(b.is_primary) - Number(a.is_primary) || (a.order_index ?? 0) - (b.order_index ?? 0))[0]
      if (photo?.url) photoBySpace.set(f.space_id, photo.url)
    }
  }
  void locale
  return spaces.map((s) => ({ slug: s.slug, image: s.image_url ?? photoBySpace.get(s.id) ?? null }))
}
