"use server"

import { Resend } from "resend"
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server"
import { logger } from "@/lib/logger"
import { updateContactStage } from "@/lib/apollo-client"
import { getSubscribedSince, getSubscriberStats } from "@/lib/subscriptions/subscriber-stats"

import { PROSPECT_STATUS_RANK, type ProspectStatus } from "@/lib/sales/prospect-status"
import { matchesChannelFilter, resolveChannel, type Channel } from "@/lib/sales/channel"
import { fetchShowcaseEvidence, isShowcase } from "@/lib/sales/showcase-evidence"
export type { ProspectStatus }

export type SequenceStatus = "not_started" | "active" | "paused" | "finished" | "replied"

/**
 * Resolved "contact" for the Sales table row — the person we're actually
 * talking to at this funnel stage. Mirrors the Owner cell on admin/companies
 * once the prospect has progressed to Draft/Listed.
 *
 *   source = "outreach"  → prospects.email / contact_name (Prospect, Contacted, Visitor)
 *   source = "signup"    → prospects.user_id → profiles + auth email (Signup)
 *   source = "owner"     → companies.owner_id → profiles + auth email (Draft, Listed;
 *                           overrides signup when a different user claimed the company)
 */
export type ProspectResolvedContact = {
  source: "outreach" | "signup" | "owner"
  name: string | null
  email: string | null
  avatarUrl: string | null
  userId: string | null
}

export type Prospect = {
  id: string
  email: string
  contact_name: string | null
  company_name: string | null
  city: string | null
  source: string
  status: ProspectStatus
  ref_code: string
  apollo_contact_id: string | null
  sequence_status: SequenceStatus
  emails_sent: number
  emails_delivered: number
  emails_opened: number
  emails_clicked: number
  last_email_opened_at: string | null
  last_email_clicked_at: string | null
  user_id: string | null
  company_id: string | null
  project_id: string | null
  last_email_sent_at: string | null
  landing_visited_at: string | null
  signed_up_at: string | null
  /** false = account created but code never verified (Signup Started);
   *  true = first session exists; null/absent = unknown or n/a. */
  signupVerified?: boolean | null
  /** When this contact's company became a subscriber — paying or
   *  founding. Not a prospect column and not a prospect status: there
   *  is no status for "bought", which is why the Contact Card used to
   *  say "Listed" about a company the Sales table already called
   *  Subscribed. Rides along like companyStatus. */
  subscribedAt?: string | null
  company_created_at: string | null
  project_published_at: string | null
  converted_at: string | null
  unsubscribed_at: string | null
  bounced_at: string | null
  complained_at: string | null
  not_interested_at: string | null
  replied_at?: string | null
  notes: string | null
  created_at: string
  updated_at: string
  resolvedContact: ProspectResolvedContact
}

export type ProspectEvent = {
  id: string
  prospect_id: string
  event_type: string
  /** Wie de rij schreef: 'admin' voor een handgestuurde mail uit de
   *  Email-popup, 'system' voor de dripwachtrij, 'app' voor de site.
   *  De tijdlijn onderscheidt er een losse mail mee van een
   *  sequence-stap — zie prospect-timeline-fused. Kwam al mee met
   *  `select("*")`, stond alleen niet in dit type. */
  event_source?: string | null
  metadata: Record<string, unknown>
  created_at: string
}

/**
 * Sequence-filter values surfaced in the /admin/sales sequence dropdown.
 * Real sequence_status values plus the three suppression states (which
 * override the row's Sequence display when set on the primary contact).
 */
export type SequenceFilterValue =
  | SequenceStatus
  | "bounced"
  | "complained"
  | "unsubscribed"
  | "not_interested"


/**
 * Resolve the Contact cell per prospect based on its funnel stage.
 * Batches profile + auth-email lookups so one admin/sales page render
 * costs O(unique users + unique company owners), not O(rows × 2).
 */
async function attachResolvedContacts(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  rows: Omit<Prospect, "resolvedContact">[],
): Promise<Prospect[]> {
  if (rows.length === 0) return []

  // Stage 1: fetch companies so we know each prospect's company.owner_id
  const companyIds = Array.from(new Set(rows.map((r) => r.company_id).filter((id): id is string => Boolean(id))))
  const companyOwnerById = new Map<string, string | null>()
  if (companyIds.length > 0) {
    const companies = await fetchAllPagesChunked<{ id: string; owner_id: string | null }>(
      companyIds,
      (chunk) => (from, to) => supabase
        .from("companies")
        .select("id, owner_id")
        .in("id", chunk)
        .range(from, to),
    )
    for (const c of companies) companyOwnerById.set(c.id, c.owner_id ?? null)
  }

  // Stage 2: collect every user id we need a profile for — signup users
  // and company owners.
  const userIds = new Set<string>()
  for (const r of rows) {
    if (r.user_id) userIds.add(r.user_id)
    const ownerId = r.company_id ? companyOwnerById.get(r.company_id) : null
    if (ownerId) userIds.add(ownerId)
  }

  // Stage 3: one batched profile query
  const profileById = new Map<string, { id: string; first_name: string | null; last_name: string | null; avatar_url: string | null }>()
  if (userIds.size > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, first_name, last_name, avatar_url")
      .in("id", Array.from(userIds))
    for (const p of profiles ?? []) profileById.set(p.id, p)
  }

  // Stage 4: auth emails. Batched — paginating listUsers once and
  // indexing by id is dramatically cheaper than one getUserById per uid
  // (the prior implementation issued N sequential HTTPS round-trips to
  // the Auth admin API — dominant cost of the whole /admin/sales
  // render). Stop paging as soon as we've covered every needed id or
  // hit the end of the user set.
  const emailByUserId = new Map<string, string>()
  if (userIds.size > 0) {
    const needed = new Set(userIds)
    const perPage = 200
    let page = 1
    while (needed.size > 0) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
      if (error) break
      const users = data?.users ?? []
      if (users.length === 0) break
      for (const u of users) {
        if (needed.has(u.id) && u.email) {
          emailByUserId.set(u.id, u.email)
          needed.delete(u.id)
        }
      }
      if (users.length < perPage) break
      page++
    }
  }

  const nameFromProfile = (
    p: { first_name: string | null; last_name: string | null } | undefined | null,
  ): string | null => {
    if (!p) return null
    return [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || null
  }

  return rows.map((r): Prospect => {
    const ownerId = r.company_id ? companyOwnerById.get(r.company_id) ?? null : null
    const ownerProfile = ownerId ? profileById.get(ownerId) : null
    const signupProfile = r.user_id ? profileById.get(r.user_id) : null

    let resolved: ProspectResolvedContact

    // Resolve to the owner profile ONLY when this prospect IS the owner
    // (email match). The old status-only condition rebranded EVERY
    // prospect of a converted company as the owner — three colleagues at
    // one firm all displayed under the claimer's name.
    const ownerEmail = ownerId ? emailByUserId.get(ownerId) ?? null : null
    const prospectIsOwner = Boolean(
      ownerEmail && r.email && ownerEmail.toLowerCase() === r.email.toLowerCase(),
    )

    if ((r.status === "owned" || r.status === "active") && ownerProfile && prospectIsOwner) {
      resolved = {
        source: "owner",
        name: nameFromProfile(ownerProfile),
        email: ownerEmail,
        avatarUrl: ownerProfile.avatar_url ?? null,
        userId: ownerId,
      }
    } else if (r.user_id && signupProfile) {
      resolved = {
        source: "signup",
        name: nameFromProfile(signupProfile),
        email: (r.user_id && emailByUserId.get(r.user_id)) ?? null,
        avatarUrl: signupProfile.avatar_url ?? null,
        userId: r.user_id,
      }
    } else {
      // Prospect, Contacted, Visitor — or a stage where the preferred
      // profile is missing. Fall back to the outreach contact fields,
      // matching what's stored on the linked companies row.
      resolved = {
        source: "outreach",
        name: r.contact_name,
        email: r.email,
        avatarUrl: null,
        userId: null,
      }
    }

    return { ...r, resolvedContact: resolved }
  })
}


// ─── One-row-per-company aggregation ────────────────────────────────────────
//
// /admin/sales rendered one row per `prospects` record, which collapsed
// company-level signal whenever a single company sat in multiple sources
// (Apollo prospect → Arco invite). The new shape is one row per company,
// with a `contacts` array carrying every prospect linked to that company
// — primary contact rendered inline, the rest stacked behind a "+N more"
// expand. Status is `max(contact.status)`; sequence is single-valued
// with priority active > paused > finished > not_started; source is the
// distinct set so a row pills both `arco` and `invites` when applicable.

export type SalesContact = {
  prospectId: string
  email: string
  phone: string | null
  contactName: string | null
  website: string | null
  source: string
  status: ProspectStatus
  sequenceStatus: SequenceStatus
  emailsSent: number
  emailsDelivered: number
  emailsOpened: number
  emailsClicked: number
  lastEmailSentAt: string | null
  lastEmailOpenedAt: string | null
  lastEmailClickedAt: string | null
  /** Set when this recipient clicked List-Unsubscribe. Renders as a
   *  red "Unsubscribed" pill alongside the inline contact row so the
   *  admin sees at a glance not to manually re-enrol them. */
  unsubscribedAt: string | null
  /** Set by the Resend webhook on email.bounced. Same UX role as
   *  unsubscribedAt — surfaces a red pill on the contact and gates
   *  every future marketing send. */
  bouncedAt: string | null
  /** Set by the Resend webhook on email.complained (recipient marked
   *  our mail as spam). Treated identically to bounced from a "stop
   *  sending" perspective. */
  complainedAt: string | null
  /** Polite decline — sequence end-state like bounced/unsubscribed
   *  (no follow-ups, gated from marketing sends) but amber, not red:
   *  it can be deliberately undone when they re-engage. */
  notInterestedAt: string | null
  createdAt: string
  updatedAt: string
  /** prospects.status_changed_at — the last funnel move. Not updatedAt,
   *  which the platform-prospect sync rewrites every fifteen minutes. */
  statusChangedAt: string | null
  refCode: string
  /** Display name + avatar for this individual contact (Owner profile when
   *  the company has been claimed and this prospect is past signup, else
   *  the outreach contact name). */
  resolvedContact: ProspectResolvedContact
  /** Most recent manual outbound touch (call/meeting/email/linkedin) —
   *  excludes notes. Read from prospects.last_outbound_at which is
   *  trigger-maintained on outbound_contact_log inserts. */
  lastOutboundAt: string | null
  /** Rep-set follow-up reminder for this contact. Written by the
   *  Log outbound modal. */
  nextFollowUpAt: string | null
  /** True when at least one inbound_emails row is linked to this
   *  prospect_id — i.e. this specific contact replied. Drives the
   *  per-contact "Email" pill in the Contacts column. Set later in
   *  fetchSalesCompanies once the inbound batch query resolves. */
  hasInboundEmail: boolean
}

export type SalesClaimedCompany = {
  id: string
  name: string
  slug: string | null
  logoUrl: string | null
  city: string | null
  phone: string | null
  primaryService: string | null
  status: string | null
  /** companies.status_changed_at — when the COMPANY last moved. From
   *  Verified on, the row's status comes from the company (see
   *  companyRowStatus), so this is the date that belongs beside it;
   *  the prospect's own status change answers a different question. */
  statusChangedAt: string | null
  ownerUserId: string | null
  ownerName: string | null
  ownerEmail: string | null
  ownerAvatarUrl: string | null
  website: string | null
  domain: string | null
  /** companies.source — 'manual' + status 'added' is een showcase in
   *  voorbereiding (promote: projecten worden geïnventariseerd). */
  source: string | null
}

export type SalesCompanyRow = {
  /** Stable id for the row. `companyId` when present, else `name:<lower>`. */
  rowId: string
  companyId: string | null
  companyName: string
  city: string | null
  /** Highest-priority contact (most-recently contacted, then most-recently created). */
  primaryContact: SalesContact
  /** All contacts including the primary, sorted desc by lastEmailSentAt then createdAt. */
  contacts: SalesContact[]
  /** Company-level info when companyId resolves; null for prospect-only rows. */
  claimedCompany: SalesClaimedCompany | null
  /** max(contacts.status) using the funnel rank below. */
  status: ProspectStatus
  /** Holds Pro right now — paying or founding. Not a prospect status:
   *  there is none, which is why the funnel counted it separately.
   *  Shown on the row because a company that bought is the one fact
   *  about it that outranks everything the sales ladder tracks. */
  isSubscribed: boolean
  /** Single sequence value: active beats paused beats finished beats not_started. */
  sequenceStatus: SequenceStatus
  /** Het acquisitiekanaal, EXCLUSIEF: precies één (lib/sales/channel.ts).
   *  Dit was een lijst, en daardoor las een gepromoveerd bedrijf
   *  "Outreach · Showcase" en matchte het beide filters. Outbound en
   *  Email staan er niet in: dat zijn overlays, zie lastOutboundAt en
   *  hasEmailActivity. */
  channel: Channel
  emailsSent: number
  emailsDelivered: number
  emailsOpened: number
  emailsClicked: number
  /** Number of contacts on this company who have unsubscribed — surfaced
   *  as a row-level "Unsubscribed" badge so the admin doesn't need to
   *  expand the contacts dropdown to see the warning. */
  unsubscribedContactCount: number
  /** When this company's funnel position last moved. Not createdAt,
   *  which answers when the prospect was imported, and not updatedAt,
   *  which the platform-prospect sync rewrites every fifteen minutes.
   *
   *  Reads from whichever ladder the row's STATUS came from, so the
   *  date and the pill beside it always describe the same move: the
   *  company's own status change from Verified on, the contact's below
   *  that — and the subscription when there is one, because that
   *  outranks both and is the one move neither trigger can see. */
  statusChangedAt: string | null
  /** When this company became a subscriber (paying or founding), from
   *  the same facts as isSubscribed so the pill and the date cannot
   *  disagree. Null when it isn't one. */
  subscribedAt: string | null
  /** Max lastEmailSentAt across contacts, null if nobody's been contacted.
   *  Kept because the contacts popup still distinguishes a sequence mail
   *  from a logged call; the TABLE shows lastContactAt instead. */
  lastContactedAt: string | null
  /** The later of lastContactedAt and lastOutboundAt — the last time we
   *  reached this company by ANY channel.
   *
   *  The table used to carry those two side by side, which asked the
   *  reader to compare two dates to answer one question ("when did we
   *  last touch them?") and to remember that a logged call and a
   *  sequence mail live in different columns. Which channel it was is a
   *  detail of the contacts popup, not of a row you scan. */
  lastContactAt: string | null
  /** Earliest pending send_at across all contacts on this row, sourced
   *  from email_drip_queue. Null when no future sends are queued. Lets
   *  admins scan "what's hitting whose inbox tomorrow" without expanding
   *  every popup. */
  nextScheduledAt: string | null
  /** Max prospects.last_outbound_at across all contacts on this row —
   *  the most recent manual outbound touch (call/meeting/email/linkedin),
   *  excluding notes. Null until something is logged via the
   *  Log outbound modal. */
  lastOutboundAt: string | null
  /** Earliest prospects.next_follow_up_at in the future across contacts.
   *  Null when nothing is scheduled. */
  nextOutboundAt: string | null
  /** True when any contact has at least one inbound_emails row linked
   *  to their prospect_id — i.e. the prospect replied. Drives the
   *  "Email" channel pill and the synthetic Email filter on
   *  /admin/sales. Outgoing sends alone don't flip this — the pill is
   *  a signal that a reply has landed, not that we sent something. */
  hasEmailActivity: boolean
  /** Earliest createdAt across contacts (when this company entered the funnel). */
  createdAt: string
  /** Call-list annotation — set only when fetched with callListOnly:
   *  why this row is in today's queue ("Follow-up due", "Created — not
   *  listed", …). Absent outside call-list mode. */
  callReason?: string | null
}

export type SalesFunnel = {
  total: number
  /** Companies holding Pro — paying or founding. Counted from
   *  subscriptions, not from a prospect status, because there is no
   *  such status. The card existed and read zero for as long as it
   *  existed, because nothing ever wrote this number. */
  subscribed: number
  prospect: number
  contacted: number
  visitor: number
  verified: number
  owned: number
  unlisted: number
  active: number
  /** Afgeschreven: pagina en eigen projecten offline. Een eindstand,
   *  net als op /admin/companies — hij hangt onder de funnel, niet erin,
   *  want je passeert hem niet. */
  deactivated: number
}

const SEQUENCE_RANK: Record<SequenceStatus, number> = {
  not_started: 0,
  finished: 1,
  paused: 2,
  active: 3,
  // Above active: when the furthest-progressed contact at a company
  // wrote back, that human signal defines the row — not a co-contact's
  // drip state (or a stale 'active' flag from the Apollo era).
  replied: 4,
}

export type SalesSortBy =
  /** The row's last funnel move — see SalesCompanyRow.statusChangedAt.
   *  Replaces created_at, which answered when a prospect was imported:
   *  useful for cohorts, useless for "who moved recently". */
  | "status_changed_at"
  /** The later of the automated mail and the manual touch — see
   *  lastContactAt. Replaces the separate last_contacted_at and
   *  last_outbound_at keys, which sorted two halves of one question. */
  | "last_contact_at"
  | "next_outbound_at"
export type SalesSortDir = "asc" | "desc"

/** Supabase/PostgREST caps every response at 1,000 rows no matter what
 *  .limit() asks for. Anything that reads "all" rows of a growing table
 *  must page — the Sales funnel silently lost every prospect older than
 *  the newest 1,000 the day the 1,000-contact import landed. `build`
 *  must return a FRESH query per call (range() mutates builders). */
async function fetchAllPages<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }>,
  hardCap = 50_000,
): Promise<{ rows: T[]; error: { message?: string } | null }> {
  const rows: T[] = []
  for (let from = 0; from < hardCap; from += 1000) {
    const { data, error } = await build(from, Math.min(from + 999, hardCap - 1))
    if (error) return { rows, error }
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length < 1000) break
  }
  return { rows, error: null }
}

/** Run a paginated query once per chunk of `ids` (parallel) and flatten.
 *  Every whole-funnel .in() must go through this: since the 1,000-
 *  prospect import, single .in() calls with 1,000+ values exceed
 *  PostgREST's URL limits and silently return nothing — that failure
 *  mode has now blanked the company links, Next email, email-stats and
 *  inbound-pill columns at various points. */
async function fetchAllPagesChunked<T>(
  ids: string[],
  build: (chunk: string[]) => (from: number, to: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }>,
  chunkSize = 100,
): Promise<T[]> {
  const results = await Promise.all(
    Array.from({ length: Math.ceil(ids.length / chunkSize) }, (_, i) =>
      fetchAllPages<T>(build(ids.slice(i * chunkSize, (i + 1) * chunkSize))),
    ),
  )
  return results.flatMap((r) => r.rows)
}

type FetchSalesCompaniesFilters = {
  /** Empty / undefined = no status filter (all statuses except 'removed'). */
  statuses?: ProspectStatus[]
  /** Empty / undefined = geen kanaalfilter. Multi-select over de vijf
   *  waarden van het kanaalmenu: invite / showcase / outreach /
   *  organic matchen het primaire kanaal, outbound en email OR'en als
   *  overlay ernaast. */
  channels?: string[]
  /** Empty / undefined = no sequence filter. Multi-select; values may
   *  be real sequence_status (active/paused/finished/not_started) or
   *  suppression states (bounced/complained/unsubscribed) which match
   *  the row's primary contact's suppression flags. */
  sequences?: SequenceFilterValue[]
  /** Dienst-ids: bedrijven met een van deze als hoofddienst of in services_offered. */
  services?: string[]
  search?: string
  offset?: number
  limit?: number
  sortBy?: SalesSortBy
  sortDir?: SalesSortDir
  /** Call-list mode: ignore other filters and return today's ranked
   *  call queue (max 10 rows, tier order). */
  callListOnly?: boolean
  /** Only companies that hold Pro. Not a status filter: `subscribed`
   *  is not a prospect status, so it cannot ride along in `statuses`
   *  and needs its own flag. */
  subscribedOnly?: boolean
}

type SalesGroupShape = {
  contacts: SalesContact[]
  companyId: string | null
  companyName: string
  city: string | null
}

type EmailEventRow = {
  provider: string
  provider_event_id: string
  recipient_email: string | null
  recipient_company_id: string | null
  event_type: string
}

/**
 * Per-row email metrics from the unified email_events table. Resolves
 * each event to a row group by recipient_company_id (preferred) or
 * recipient_email (when the event was logged before company linking).
 *
 * Dedupe by `(provider, provider_event_id)` — the unique key on
 * email_events — so an event reachable through both joins is only
 * counted once.
 */
async function loadEmailEventCounts(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  groups: Map<string, SalesGroupShape>,
): Promise<Map<string, { sent: number; delivered: number; opened: number; clicked: number }>> {
  const emailToRowKeys = new Map<string, Set<string>>()
  const cidToRowKey = new Map<string, string>()
  for (const [rowKey, g] of groups.entries()) {
    if (g.companyId) cidToRowKey.set(g.companyId, rowKey)
    for (const c of g.contacts) {
      const lower = c.email.toLowerCase()
      if (!emailToRowKeys.has(lower)) emailToRowKeys.set(lower, new Set())
      emailToRowKeys.get(lower)!.add(rowKey)
    }
  }

  const emailList = Array.from(emailToRowKeys.keys()).filter(Boolean)
  const cidList = Array.from(cidToRowKey.keys())

  if (emailList.length === 0 && cidList.length === 0) return new Map()

  // Two queries (instead of one .or()) so each can use its index cleanly.
  // 50k cap is well above current sales volume; if we exceed that the
  // counts will silently undercount, which is preferable to timing out.
  const queries: Promise<EmailEventRow[]>[] = []
  if (emailList.length > 0) {
    queries.push(
      fetchAllPagesChunked<EmailEventRow>(
        emailList,
        (chunk) => (from, to) =>
          (supabase as any)
            .from("email_events")
            .select("provider, provider_event_id, recipient_email, recipient_company_id, event_type")
            .in("recipient_email", chunk)
            .order("occurred_at", { ascending: false })
            .range(from, to),
      ),
    )
  }
  if (cidList.length > 0) {
    queries.push(
      fetchAllPagesChunked<EmailEventRow>(
        cidList,
        (chunk) => (from, to) =>
          (supabase as any)
            .from("email_events")
            .select("provider, provider_event_id, recipient_email, recipient_company_id, event_type")
            .in("recipient_company_id", chunk)
            .order("occurred_at", { ascending: false })
            .range(from, to),
      ),
    )
  }

  const results = await Promise.all(queries)
  const evRows: EmailEventRow[] = results.flat()

  const counts = new Map<string, { sent: number; delivered: number; opened: number; clicked: number }>()
  const seenIds = new Set<string>()

  for (const ev of evRows) {
    const dedupeKey = `${ev.provider}:${ev.provider_event_id}`
    if (seenIds.has(dedupeKey)) continue
    seenIds.add(dedupeKey)

    let rowKey: string | undefined
    if (ev.recipient_company_id && cidToRowKey.has(ev.recipient_company_id)) {
      rowKey = cidToRowKey.get(ev.recipient_company_id)
    } else if (ev.recipient_email) {
      // Only attribute by email when exactly one row owns that email —
      // ambiguous cross-row matches are dropped to keep counts honest.
      const set = emailToRowKeys.get(ev.recipient_email.toLowerCase())
      if (set && set.size === 1) rowKey = set.values().next().value
    }
    if (!rowKey) continue

    const c = counts.get(rowKey) ?? { sent: 0, delivered: 0, opened: 0, clicked: 0 }
    if (ev.event_type === "sent") c.sent++
    else if (ev.event_type === "delivered") c.delivered++
    else if (ev.event_type === "opened") c.opened++
    else if (ev.event_type === "clicked") c.clicked++
    counts.set(rowKey, c)
  }

  return counts
}

/**
 * For each row in `groups`, return the earliest pending email_drip_queue
 * send_at across any of the row's contact emails. Pending = not sent, not
 * cancelled, send_at in the future (past-due rows are about to fire and
 * carry no useful "next contact" signal).
 *
 * Email-keyed: drip queue rows always carry recipient email, and the same
 * email may legitimately have queued sends across multiple companies (e.g.
 * an architect listed against two firms). When that happens the same
 * email's min(send_at) shows up under both groups — accurate for "what's
 * the next time we'll email this person from this row's perspective."
 *
 * Sales-templates only: a contact who signed up as a homeowner gets
 * enrolled in the homeowner-welcome series (welcome-homeowner →
 * discover-projects → find-professionals). Those are onboarding sends,
 * not sales touches, so the "Next contact" column on /admin/sales
 * filters them out.
 */
const SALES_TEMPLATE_PREFIXES = ["prospect-", "outreach-", "new-professional-"]
const SALES_TEMPLATES_EXACT = ["professional-invite"]

async function loadNextScheduledByGroup(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  groups: Map<string, SalesGroupShape>,
): Promise<Map<string, string>> {
  const emailToRowKeys = new Map<string, Set<string>>()
  for (const [rowKey, g] of groups.entries()) {
    for (const c of g.contacts) {
      const lower = c.email.toLowerCase()
      if (!emailToRowKeys.has(lower)) emailToRowKeys.set(lower, new Set())
      emailToRowKeys.get(lower)!.add(rowKey)
    }
  }

  const emailList = Array.from(emailToRowKeys.keys()).filter(Boolean)
  if (emailList.length === 0) return new Map()

  // Chunked — since the 1,000-prospect import the funnel holds ~1,200
  // emails; a single .in() blows past PostgREST's URL/row limits and
  // silently returns nothing, blanking the Next email column for every
  // row (same failure mode as the claimed-company lookup).
  const nowIso = new Date().toISOString()
  const EMAIL_CHUNK = 100
  const chunkResults = await Promise.all(
    Array.from({ length: Math.ceil(emailList.length / EMAIL_CHUNK) }, (_, i) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any)
        .from("email_drip_queue")
        .select("email, send_at, template")
        .in("email", emailList.slice(i * EMAIL_CHUNK, (i + 1) * EMAIL_CHUNK))
        .is("sent_at", null)
        .is("cancelled_at", null)
        .gte("send_at", nowIso)
        .order("send_at", { ascending: true })
        .limit(1000),
    ),
  )
  const rows = chunkResults.flatMap(
    (r: { data: Array<{ email: string; send_at: string; template: string }> | null }) => r.data ?? [],
  )
  const isSalesTemplate = (tpl: string): boolean =>
    SALES_TEMPLATE_PREFIXES.some((p) => tpl.startsWith(p))
    || SALES_TEMPLATES_EXACT.includes(tpl)
  const minByRow = new Map<string, string>()
  for (const r of rows) {
    if (!isSalesTemplate(r.template)) continue
    const rowKeys = emailToRowKeys.get(r.email.toLowerCase())
    if (!rowKeys) continue
    for (const rowKey of rowKeys) {
      const existing = minByRow.get(rowKey)
      if (!existing || r.send_at < existing) {
        minByRow.set(rowKey, r.send_at)
      }
    }
  }
  return minByRow
}

/**
 * Server data for /admin/sales. Returns one row per company with all
 * contacts aggregated, plus a per-company funnel count and the total
 * row count for pagination.
 *
 * Filters apply post-aggregation — pre-filtering at SQL would drop
 * contacts before grouping and skew the per-company status/sequence
 * derivations. Cap of 5k prospects is enough for current scale; if we
 * cross that, push aggregation into a SQL function.
 */
export async function fetchSalesCompanies(filters: FetchSalesCompaniesFilters = {}): Promise<{
  companies: SalesCompanyRow[]
  totalCompanies: number
  funnel: SalesFunnel
  /** Size of today's call queue (max 10) — counted across the full
   *  unfiltered dataset so the toolbar button is a stable "global"
   *  signal, independent of status / source / sequence / search
   *  narrowing. */
  error?: string
}> {
  const supabase = createServiceRoleSupabaseClient()
  // Read once for the whole page, from the same helper the funnel and
  // /companies use. Three screens asking the same question three ways
  // is how they end up disagreeing.
  //
  // Membership AND the date it started, so the Subscribed pill and the
  // Last change date beside it come from one read of one source.
  const subscribedSince = await getSubscribedSince()
  const {
    statuses,
    channels,
    sequences,
    services,
    search,
    offset = 0,
    limit = 50,
    // Serves the server-rendered first paint, where /sales calls this
    // with nothing but a limit. Kept in step with the client's initial
    // state — the two defaults are one decision written twice, and if
    // they drift the table resorts itself as soon as the client mounts.
    sortBy = "status_changed_at",
    sortDir = "desc",
    callListOnly = false,
    subscribedOnly = false,
  } = filters

  // Explicit column list — SELECT * pulled ~40 columns per prospect
  // (Apollo blobs, notes, lifecycle timestamps we don't render). Only
  // the fields consumed by fetchSalesCompanies + attachResolvedContacts
  // downstream. Shrinks the payload considerably at 5000 rows and keeps
  // the query index-only where possible.
  const PROSPECT_COLUMNS = [
    "id", "email", "contact_name", "company_id", "company_name", "city",
    "source", "status", "sequence_status",
    "emails_sent", "emails_delivered", "emails_opened", "emails_clicked",
    "last_email_sent_at", "last_email_opened_at", "last_email_clicked_at",
    "created_at", "updated_at", "status_changed_at", "ref_code", "user_id", "website",
    "unsubscribed_at", "bounced_at", "complained_at", "not_interested_at",
    "replied_at", "last_outbound_at", "next_follow_up_at", "phone",
  ].join(", ")
  const { rows: data, error } = await fetchAllPages<Record<string, unknown>>(
    (from, to) => supabase
      .from("prospects")
      .select(PROSPECT_COLUMNS)
      // Cast — 'removed' is in the live enum (migration 152) but the
      // auto-generated types lag behind.
      .neq("status", "removed" as never)
      .order("created_at", { ascending: false })
      .range(from, to),
    5000,
  )

  if (error) {
    console.error("Failed to fetch prospects for sales aggregation", error)
    return { companies: [], totalCompanies: 0, funnel: EMPTY_SALES_FUNNEL, error: error.message }
  }

  const rawRows = (data ?? []) as unknown as Omit<Prospect, "resolvedContact">[]
  const prospectsWithContact = await attachResolvedContacts(supabase, rawRows)

  // Prospect ids with at least one inbound_emails row linked to them —
  // resolved up-front so per-contact hasInboundEmail is set at
  // construction time. Powers the per-contact "Email" pill in the
  // Contacts column and, aggregated at the row level, the synthetic
  // Email channel filter + pill. Batched as a single IN() query.
  const allProspectIds = Array.from(new Set(rawRows.map((r) => r.id).filter(Boolean)))
  const inboundProspectIds = new Set<string>()
  if (allProspectIds.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inboundRows = await fetchAllPagesChunked<{ prospect_id: string | null }>(
      allProspectIds,
      (chunk) => (from, to) => (supabase as any)
        .from("inbound_emails")
        .select("prospect_id")
        .in("prospect_id", chunk)
        .order("received_at", { ascending: false })
        .range(from, to),
    )
    for (const r of inboundRows) {
      if (r.prospect_id) inboundProspectIds.add(r.prospect_id)
    }
  }

  // Pending queue rows flip the sequence pill back to Active: the
  // contacted drip may read "finished", but a queued stage mail
  // (visitor-nudge, verified-reminder) means the machine is still
  // working this contact — the same verdict the contact panel reaches
  // from its queued step. Scoped to the sales mail families so a
  // pending homeowner-onboarding row never marks a sales row active.
  const pendingMailEmails = new Set<string>()
  {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: pendingRows } = await (supabase as any)
      .from("email_drip_queue")
      .select("email")
      .is("sent_at", null)
      .is("cancelled_at", null)
      .in("template", [
        "outreach-intro", "outreach-followup", "outreach-final",
        "prospect-intro", "prospect-followup", "prospect-final",
        "new-professional-invite", "new-professional-followup", "new-professional-final",
        "visitor-nudge", "visitor-nudge-2", "verified-reminder", "owned-welcome",
        "company-live", "listed-professionals", "listed-backlink",
      ])
    for (const r of (pendingRows ?? []) as Array<{ email: string | null }>) {
      if (r.email) pendingMailEmails.add(r.email.toLowerCase())
    }
  }

  // Convert prospect rows to flat SalesContact objects.
  const contacts: SalesContact[] = prospectsWithContact.map((p): SalesContact => ({
    prospectId: p.id,
    email: p.email,
    contactName: p.contact_name,
    website: (p as any).website ?? null,
    source: p.source,
    status: p.status,
    phone: (p as any).phone ?? null,
    // Active betekent: er staat een mail klaar. De opgeslagen vlag zegt
    // dat niet — die springt alleen op 'finished' als een `-final`
    // daadwerkelijk uitgaat of als de claim via prospect-ref landt, en
    // 452 contacten lazen daardoor Active met een lege wachtrij (307
    // Visitors die hun nudge allang gehad hebben). De wachtrij wint nu
    // in beide richtingen, niet alleen omhoog.
    //
    // De KOLOM blijft wat hij is: hij stuurt release-outreach-batch
    // (`sequence_status = 'not_started'`), Pause/Finish/Restart en de
    // Apollo-webhook. Dit is een weergave, zoals displayStatus op
    // /admin/companies.
    sequenceStatus: pendingMailEmails.has(p.email.toLowerCase()) ? "active"
      : (p as any).replied_at ? "replied"
      : p.sequence_status === "active" ? "finished"
      : p.sequence_status,
    emailsSent: p.emails_sent ?? 0,
    emailsDelivered: p.emails_delivered ?? 0,
    emailsOpened: p.emails_opened ?? 0,
    emailsClicked: p.emails_clicked ?? 0,
    statusChangedAt: (p as any).status_changed_at ?? null,
    lastEmailSentAt: p.last_email_sent_at,
    lastEmailOpenedAt: p.last_email_opened_at,
    lastEmailClickedAt: p.last_email_clicked_at,
    unsubscribedAt: (p as any).unsubscribed_at ?? null,
    bouncedAt: (p as any).bounced_at ?? null,
    complainedAt: (p as any).complained_at ?? null,
    notInterestedAt: (p as any).not_interested_at ?? null,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    refCode: p.ref_code,
    resolvedContact: p.resolvedContact,
    // Cast — outbound columns added by the outbound_contact_log migration;
    // generated types lag behind.
    lastOutboundAt: (p as any).last_outbound_at ?? null,
    nextFollowUpAt: (p as any).next_follow_up_at ?? null,
    hasInboundEmail: inboundProspectIds.has(p.id),
  }))

  // Group key: company_id when present, else lower(trim(company_name)).
  // Prospects with neither become singleton rows keyed by their email.
  const groupKey = (
    c: SalesContact,
    p: Omit<Prospect, "resolvedContact">,
  ): string => {
    if (p.company_id) return `cid:${p.company_id}`
    const name = (p.company_name ?? "").trim().toLowerCase()
    if (name) return `name:${name}`
    return `email:${c.email.toLowerCase()}`
  }

  const groups = new Map<
    string,
    { contacts: SalesContact[]; companyId: string | null; companyName: string; city: string | null }
  >()
  for (let i = 0; i < contacts.length; i++) {
    const c = contacts[i]
    const p = rawRows[i]
    const key = groupKey(c, p)
    const existing = groups.get(key)
    if (existing) {
      existing.contacts.push(c)
      // Backfill missing company metadata from any contact in the group.
      if (!existing.companyId && p.company_id) existing.companyId = p.company_id
      if (!existing.city && p.city) existing.city = p.city
    } else {
      groups.set(key, {
        contacts: [c],
        companyId: p.company_id ?? null,
        companyName: p.company_name?.trim() || c.email.split("@")[1] || "Unknown",
        city: p.city ?? null,
      })
    }
  }

  // Resolve claimed-company metadata for distinct companyIds.
  const companyIds = Array.from(
    new Set(
      Array.from(groups.values())
        .map((g) => g.companyId)
        .filter((id): id is string => Boolean(id)),
    ),
  )
  const claimedById = new Map<string, SalesClaimedCompany>()
  if (companyIds.length > 0) {
    // Chunked — since the 1,000-prospect Apollo import, every prospect
    // carries a company_id, so this list is ~1,100+ ids. A single
    // .in() both blows past PostgREST's 1,000-row response cap and
    // produces a ~40KB query URL; either way rows silently lose their
    // claimed-company metadata (no logo, no slug link, no status).
    const CHUNK = 100
    const chunkResults = await Promise.all(
      Array.from({ length: Math.ceil(companyIds.length / CHUNK) }, (_, i) =>
        supabase
          .from("companies")
          .select("id, name, slug, logo_url, city, phone, owner_id, status, status_changed_at, website, domain, source, primary_service:categories!companies_primary_service_id_fkey(name)")
          .in("id", companyIds.slice(i * CHUNK, (i + 1) * CHUNK)),
      ),
    )
    const companies = chunkResults.flatMap((r) => r.data ?? [])

    const ownerIds = Array.from(
      new Set((companies ?? []).map((c: any) => c.owner_id).filter((id: unknown): id is string => Boolean(id))),
    )

    const ownerProfileById = new Map<string, { id: string; first_name: string | null; last_name: string | null; avatar_url: string | null }>()
    if (ownerIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, avatar_url")
        .in("id", ownerIds)
      for (const pf of profiles ?? []) ownerProfileById.set(pf.id, pf as any)
    }
    // Same batched pattern as attachResolvedContacts — one paginated
    // listUsers pass instead of N per-owner getUserById round-trips.
    const ownerEmailById = new Map<string, string>()
    if (ownerIds.length > 0) {
      const needed = new Set(ownerIds)
      const perPage = 200
      let page = 1
      while (needed.size > 0) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
        if (error) break
        const users = data?.users ?? []
        if (users.length === 0) break
        for (const u of users) {
          if (needed.has(u.id) && u.email) {
            ownerEmailById.set(u.id, u.email)
            needed.delete(u.id)
          }
        }
        if (users.length < perPage) break
        page++
      }
    }

    for (const c of companies ?? []) {
      const cc = c as any
      const ownerProfile = cc.owner_id ? ownerProfileById.get(cc.owner_id) : null
      const ownerName = ownerProfile
        ? [ownerProfile.first_name, ownerProfile.last_name].filter(Boolean).join(" ").trim() || null
        : null
      claimedById.set(cc.id, {
        id: cc.id,
        name: cc.name,
        slug: cc.slug ?? null,
        logoUrl: cc.logo_url ?? null,
        city: cc.city ?? null,
        phone: cc.phone ?? null,
        primaryService: cc.primary_service?.name ?? null,
        status: cc.status ?? null,
        statusChangedAt: cc.status_changed_at ?? null,
        ownerUserId: cc.owner_id ?? null,
        ownerName,
        ownerEmail: cc.owner_id ? ownerEmailById.get(cc.owner_id) ?? null : null,
        ownerAvatarUrl: ownerProfile?.avatar_url ?? null,
        website: cc.website ?? null,
        domain: cc.domain ?? null,
        source: cc.source ?? null,
      })
    }
  }

  // Build aggregated rows.
  const aggregateContacts = (cs: SalesContact[]): {
    status: ProspectStatus
    sequenceStatus: SequenceStatus
    sources: string[]
    emailsSent: number
    emailsDelivered: number
    emailsOpened: number
    emailsClicked: number
    lastContactedAt: string | null
    createdAt: string
    statusChangedAt: string | null
  } => {
    let status: ProspectStatus = "prospect"
    let statusRank = -1
    let sequenceStatus: SequenceStatus = "not_started"
    let sequenceRank = -1
    const sourceSet = new Set<string>()
    let emailsSent = 0
    let emailsDelivered = 0
    let emailsOpened = 0
    let emailsClicked = 0
    let lastContactedAt: string | null = null
    let createdAt: string = cs[0]?.createdAt ?? new Date().toISOString()
    // Follows the row's status rather than the contacts' max: the row
    // shows the furthest-progressed contact, so the date that belongs
    // beside it is when THAT contact reached it. A colleague still
    // sitting at 'contacted' moving yesterday is not this company
    // moving. Ties within the same status take the later moment.
    let statusChangedAt: string | null = null

    for (const c of cs) {
      sourceSet.add(c.source)
      const sRank = PROSPECT_STATUS_RANK[c.status] ?? 0
      if (sRank > statusRank) {
        statusRank = sRank
        status = c.status
        statusChangedAt = c.statusChangedAt
      } else if (sRank === statusRank && c.statusChangedAt
        && (!statusChangedAt || c.statusChangedAt > statusChangedAt)) {
        statusChangedAt = c.statusChangedAt
      }
      const qRank = SEQUENCE_RANK[c.sequenceStatus] ?? 0
      if (qRank > sequenceRank) {
        sequenceRank = qRank
        sequenceStatus = c.sequenceStatus
      }
      emailsSent += c.emailsSent
      emailsDelivered += c.emailsDelivered
      emailsOpened += c.emailsOpened
      emailsClicked += c.emailsClicked
      if (c.lastEmailSentAt && (!lastContactedAt || c.lastEmailSentAt > lastContactedAt)) {
        lastContactedAt = c.lastEmailSentAt
      }
      if (c.createdAt < createdAt) createdAt = c.createdAt
    }

    return {
      status,
      sequenceStatus,
      sources: Array.from(sourceSet).sort(),
      emailsSent,
      emailsDelivered,
      emailsOpened,
      emailsClicked,
      lastContactedAt,
      createdAt,
      statusChangedAt,
    }
  }

  // Highest funnel status first (signup above contacted, etc.) so the
  // visible primary contact is the furthest-progressed person at the
  // company; recency breaks ties within the same status.
  const sortContactsByRecency = (cs: SalesContact[]): SalesContact[] =>
    cs.slice().sort((a, b) => {
      const aRank = PROSPECT_STATUS_RANK[a.status] ?? 0
      const bRank = PROSPECT_STATUS_RANK[b.status] ?? 0
      if (aRank !== bRank) return bRank - aRank
      const at = a.lastEmailSentAt ?? ""
      const bt = b.lastEmailSentAt ?? ""
      if (at !== bt) return bt.localeCompare(at)
      return b.createdAt.localeCompare(a.createdAt)
    })

  // Per-row email counts sourced from email_events — the unified events
  // table is the source of truth post-migration 151. Falls back to the
  // per-prospect counters from aggregateContacts() when email_events
  // returns nothing for a row (e.g. Apollo rows whose email_events
  // backfill hasn't run yet).
  const emailEventCounts = await loadEmailEventCounts(supabase, groups)
  const nextScheduledByGroup = await loadNextScheduledByGroup(supabase, groups)
  // Eén keer opgehaald, voor alle rijen — zie het sources-blok hieronder.
  const showcaseEvidence = await fetchShowcaseEvidence(supabase)

  let rows: SalesCompanyRow[] = Array.from(groups.entries()).map(([key, g]): SalesCompanyRow => {
    const sortedContacts = sortContactsByRecency(g.contacts)
    const agg = aggregateContacts(sortedContacts)
    const claimed = g.companyId ? claimedById.get(g.companyId) ?? null : null
    // From Verified on, the ROW follows the company — the company
    // status is a fact about the firm, so it derives from the join
    // instead of being stamped onto a colleague's contact row. Below
    // Verified (added/prospected/invited or no link) the row keeps the
    // furthest CONTACT stage: that part is outreach history.
    // 'unlisted' only counts when the company is actually CLAIMED: an
    // ownerless company can be unlisted too (a showcase/invite page
    // that went dark), but that firm never converted — its Sales row
    // keeps the contact stage instead of parking above Owned.
    const companyRowStatus: ProspectStatus | null =
      // Deactivated wint van alles. Het bedrijf is met pagina en
      // projecten offline gehaald omdat het niet wilde; zonder deze tak
      // viel de rij terug op de status van het CONTACT en bleef een
      // afgeschreven bedrijf als Visitor of Contacted in de lijst staan
      // — een open lead die er geen is.
      claimed?.status === "deactivated" ? "deactivated"
      : claimed?.status === "listed" ? "active"
      : claimed?.status === "unlisted" && claimed.ownerUserId ? "unlisted"
      : claimed?.status === "owned" ? "owned"
      : claimed?.status === "verified" ? "verified"
      : null
    const events = emailEventCounts.get(key)
    // Use email_events when present (any event_type seen) — otherwise
    // fall back to the prospect-derived counts so older rows still
    // render their historical metrics until the backfill catches up.
    const hasEventCoverage = events && (events.sent + events.delivered + events.opened + events.clicked) > 0
    // Hoisted out of the object literal: lastContactAt is built from it
    // as well, and computing the same reduce twice would be the start of
    // the two drifting apart.
    const lastOutboundForRow = sortedContacts.reduce<string | null>((acc, c) => {
      if (!c.lastOutboundAt) return acc
      return !acc || c.lastOutboundAt > acc ? c.lastOutboundAt : acc
    }, null)
    // Hoisted for the same reason: both statusChangedAt and
    // subscribedAt below are built from it.
    const subscribedAtForRow = g.companyId ? subscribedSince.get(g.companyId) ?? null : null
    return {
      rowId: key,
      companyId: g.companyId,
      companyName: claimed?.name ?? g.companyName,
      city: claimed?.city ?? g.city,
      primaryContact: sortedContacts[0],
      contacts: sortedContacts,
      claimedCompany: claimed,
      status: companyRowStatus ?? agg.status,
      // has(), not subscribedAtForRow — membership is the question, and
      // a subscriber whose start date never got recorded is still one.
      isSubscribed: g.companyId ? subscribedSince.has(g.companyId) : false,
      sequenceStatus: agg.sequenceStatus,
      // ÉÉN kanaal, niet een stapel. Een upgrade vervangt: een koud
      // contact dat later een showcasepagina kreeg is Showcase, punt.
      //
      // Hiervoor was dit een verzameling waar showcase-bewijs bij werd
      // OPGETELD, dus zo'n bedrijf las "Outreach · Showcase", matchte
      // beide filters en telde in twee funnelkolommen tegelijk. De
      // ladder staat in lib/sales/channel.ts en wordt ook door
      // /admin/companies gelezen.
      //
      // 'manual' heeft geen eigen tak: dat is herkomst, geen kanaal.
      // Een met de hand toegevoegd contact wordt via Showcase of
      // Outreach benaderd als ieder ander, en belandt hier dus op het
      // bewijs dat er wél is.
      //
      // Showcase komt uit het BEWIJS (verstuurde of klaarstaande
      // showcase-mail, of een geconverteerd bedrijf dat als showcase
      // binnenkwam) in plaats van uit `companies.status === 'prospected'`.
      // Die status is een huidige stand: een showcasebedrijf dat gaat
      // listen verlaat hem, waarna de tabel het kanaal kwijtraakt —
      // precies bij de bedrijven die het bewijzen. Zie
      // lib/sales/showcase-evidence.ts.
      channel: resolveChannel({
        invite: agg.sources.includes("invites"),
        showcase: agg.sources.includes("arco") || isShowcase(g.companyId, showcaseEvidence),
        // 'manual' valt op outreach als er geen showcase boven ligt —
        // dezelfde keuze die channelForSource maakte, nu als tak van de
        // ladder in plaats van als vertaling vooraf.
        outreach: agg.sources.includes("apollo") || agg.sources.includes("manual"),
      }),
      emailsSent: hasEventCoverage ? events.sent : agg.emailsSent,
      emailsDelivered: hasEventCoverage ? events.delivered : agg.emailsDelivered,
      emailsOpened: hasEventCoverage ? events.opened : agg.emailsOpened,
      emailsClicked: hasEventCoverage ? events.clicked : agg.emailsClicked,
      unsubscribedContactCount: sortedContacts.filter((c) => c.unsubscribedAt).length,
      lastContactedAt: agg.lastContactedAt,
      nextScheduledAt: nextScheduledByGroup.get(key) ?? null,
      lastOutboundAt: lastOutboundForRow,
      lastContactAt: [agg.lastContactedAt, lastOutboundForRow]
        .filter((v): v is string => Boolean(v))
        .sort()
        .at(-1) ?? null,
      nextOutboundAt: sortedContacts.reduce<string | null>((acc, c) => {
        // Future-only: ignore overdue follow-ups for sorting purposes, but
        // still keep the soonest. Overdue handling is purely cosmetic in
        // the table — we show a red dot if the date is past now().
        if (!c.nextFollowUpAt) return acc
        return !acc || c.nextFollowUpAt < acc ? c.nextFollowUpAt : acc
      }, null),
      hasEmailActivity: sortedContacts.some((c) => c.hasInboundEmail),
      createdAt: agg.createdAt,
      // The date has to describe the status standing next to it.
      //
      // Three ladders feed this row and until now the column only read
      // the bottom one. The row's status comes from the COMPANY from
      // Verified on (companyRowStatus above), so pairing it with the
      // contact's status change dated the wrong event. And above both
      // sits the subscription, which the table has always shown as the
      // row's status — while nothing stamped a date for it, because no
      // status column changes when a company buys. Studio Melanie
      // Parker subscribed on 1 October and read as last changed on 15
      // September.
      statusChangedAt: [
        companyRowStatus ? claimed?.statusChangedAt ?? null : agg.statusChangedAt,
        subscribedAtForRow,
      ]
        .filter((v): v is string => Boolean(v))
        .sort()
        .at(-1) ?? null,
      subscribedAt: subscribedAtForRow,
    }
  })

  // Global Outbound-due count — computed BEFORE any filter so the
  // toolbar button + header badge stay stable when the admin narrows by
  // status / source / sequence / search. End-of-today cutoff (local) so
  // "today" follow-ups stay due all day. Compared as ISO strings, which
  // sort lexicographically the same as chronologically for the format
  // `YYYY-MM-DDTHH:mm:ss.sssZ`.
  const endOfTodayIso = (() => {
    const d = new Date()
    d.setHours(23, 59, 59, 999)
    return d.toISOString()
  })()
  // ── Call-list ranking — the daily action queue ─────────────────────
  // Tiers (lower = call first):
  //   1 follow-up due (next_follow_up_at <= EOD today)
  //   2 company Created but not Listed — one call from going live
  //   3 signed up, never claimed
  //   4 visited, email sequence exhausted — phone is the only channel left
  //   5 visited (sequence still running)
  // Exclusions: suppressed primary contact; a FUTURE next_follow_up_at
  // (deliberately scheduled / snoozed — Skip sets +7d); an outbound
  // touch in the last 7 days (cooldown). Capped at 10 — it's a queue,
  // not a backlog; #11 waits for tomorrow's ranking.
  const CALL_COOLDOWN_MS = 7 * 86_400_000
  const nowMs = Date.now()
  const callTierFor = (r: SalesCompanyRow): { tier: number; reason: string } | null => {
    const c = r.primaryContact
    if (c.complainedAt || c.bouncedAt || c.unsubscribedAt || c.notInterestedAt) return null
    if (r.nextOutboundAt && r.nextOutboundAt <= endOfTodayIso) return { tier: 1, reason: "Follow-up due" }
    if (r.nextOutboundAt && r.nextOutboundAt > endOfTodayIso) return null
    if (r.lastOutboundAt && nowMs - new Date(r.lastOutboundAt).getTime() < CALL_COOLDOWN_MS) return null
    if (r.status === "owned") return { tier: 2, reason: "Owned — not listed" }
    if (r.status === "verified") return { tier: 3, reason: "Verified — claim unfinished" }
    // Row-level sequenceStatus aggregates to active/paused/finished/
    // not_started; contact-level cancelled collapses into that set, so
    // "finished" alone marks the emails-exhausted state here.
    if (r.status === "visitor" && r.sequenceStatus === "finished") {
      return { tier: 4, reason: "Visited — emails done" }
    }
    if (r.status === "visitor") return { tier: 5, reason: "Visited" }
    return null
  }
  const rankedCallList = rows
    .map((r) => ({ r, t: callTierFor(r) }))
    .filter((x): x is { r: SalesCompanyRow; t: { tier: number; reason: string } } => x.t !== null)
    .sort((a, b) =>
      a.t.tier - b.t.tier
      || (b.r.lastContactedAt ?? "").localeCompare(a.r.lastContactedAt ?? ""))
    .slice(0, 10)

  // Filter ordering matters for the funnel:
  //   - Source, sequence and search narrow the funnel (the user wants to
  //     see conversion for just the selected channel / sequence /
  //     matching set).
  //   - Status narrows only the table (filtering by "Contacted"
  //     mustn't zero out every other funnel card — the cards are also
  //     the toggle for that filter).
  // So we apply source + sequence + search first, compute the funnel
  // against that narrowed set, then apply status as a table-only filter.
  if (services && services.length > 0) {
    // Zoals het servicefilter op /companies: hoofddienst óf een van de
    // aangeboden diensten. Eén query op companies, dan de rijen erop
    // filteren; de funnel rekent op de versmalde set zoals bij kanaal.
    const list = services.join(",")
    const { data: svcCompanies } = await supabase
      .from("companies")
      .select("id")
      .or(`primary_service_id.in.(${list}),services_offered.ov.{${list}}`)
      .limit(5000)
    const allowed = new Set(((svcCompanies ?? []) as Array<{ id: string }>).map((c) => c.id))
    rows = rows.filter((r) => r.companyId != null && allowed.has(r.companyId))
  }
  if (channels && channels.length > 0) {
    // Het primaire kanaal matcht exact; outbound en email OR'en als
    // overlay ernaast, zodat "Showcase + Outbound" alles teruggeeft dat
    // showcase IS of outbound geraakt is — en een showcasebedrijf dat we
    // gebeld hebben onder beide valt.
    rows = rows.filter((r) => matchesChannelFilter(channels, r.channel, {
      outbound: Boolean(r.lastOutboundAt),
      email: r.hasEmailActivity,
    }))
  }
  if (sequences && sequences.length > 0) {
    // Suppression beats real sequence_status for display, so mirror that
    // here: a 'finished' contact who bounced shows up only under the
    // "Bounced" filter, not "Finished". Priority complained > bounced >
    // unsubscribed (matches getSuppressionState in the popup renderer).
    const set = new Set<SequenceFilterValue>(sequences)
    rows = rows.filter((r) => {
      const c = r.primaryContact
      if (c.complainedAt) return set.has("complained")
      if (c.bouncedAt) return set.has("bounced")
      if (c.unsubscribedAt) return set.has("unsubscribed")
      return set.has(r.sequenceStatus)
    })
  }
  if (search) {
    const needle = search.toLowerCase()
    rows = rows.filter((r) => {
      if (r.companyName.toLowerCase().includes(needle)) return true
      if (r.city?.toLowerCase().includes(needle)) return true
      if (r.country?.toLowerCase().includes(needle)) return true
      if (r.companyDomain?.toLowerCase().includes(needle)) return true
      if (r.contacts.some((c) =>
        c.email.toLowerCase().includes(needle) ||
        c.contactName?.toLowerCase().includes(needle) ||
        c.resolvedContact.name?.toLowerCase().includes(needle))) return true
      return false
    })
  }

  // Per-company funnel — counted AFTER source + sequence + search filters
  // so the cards reflect the currently-visible cohort. Status is applied
  // below this, so the cards stay stable when the admin clicks a funnel
  // stage to narrow the table.
  // ONE ROW, ONE STAGE — including Subscribed.
  //
  // Every other stage here is exclusive: a row shows its furthest
  // position and is counted there only, so a Listed company is not
  // also tallied under Visitor it passed through months ago. Subscribed
  // was the exception — incremented ON TOP of the ladder stage — so the
  // cards no longer summed to total, and a company that had bought
  // appeared under the Listed filter wearing a Subscribed pill, which
  // reads as a bug because every other pill names the bucket its row
  // is in.
  //
  // This is the rule /companies already applies (its `effective` status,
  // used for its filter, sort, pill and funnel alike). /sales was the
  // odd one out.
  //
  // The cost is deliberate: "Listed" now means listed and not yet
  // subscribed. That is what a funnel stage means everywhere else on
  // this page.
  const effectiveStatus = (r: SalesCompanyRow): ProspectStatus | "subscribed" =>
    r.isSubscribed ? "subscribed" : r.status

  const funnel: SalesFunnel = { ...EMPTY_SALES_FUNNEL }
  for (const r of rows) {
    funnel.total++
    const stage = effectiveStatus(r)
    if (stage in funnel) (funnel as any)[stage]++
  }

  // Status and Subscribed are ONE filter over that one partition, not
  // two ANDed ones. They used to be separate steps, which made the
  // dropdown mean two different things at once: ticking two statuses
  // unions them, but ticking a status AND Subscribed intersected them
  // — "Contacted + Subscribed" returned only companies that were both,
  // where every other pair in that list returns either.
  if ((statuses && statuses.length > 0) || subscribedOnly) {
    const set = new Set<ProspectStatus | "subscribed">(statuses ?? [])
    if (subscribedOnly) set.add("subscribed")
    rows = rows.filter((r) => set.has(effectiveStatus(r)))
  }

  // Call-list mode replaces the remaining filters + sort entirely: the
  // ranked queue IS the view. Reason annotations travel on the rows.
  if (callListOnly) {
    const annotated = rankedCallList.map(({ r, t }) => ({ ...r, callReason: t.reason }))
    return {
      companies: annotated,
      totalCompanies: annotated.length,
      funnel,
    }
  }

  // Sort. nulls go to the bottom regardless of direction so empty values
  // never float to the top of either ascending or descending sort.
  const dir = sortDir === "asc" ? 1 : -1
  const pickSortValue = (r: SalesCompanyRow): string | null => {
    if (sortBy === "status_changed_at") return r.statusChangedAt
    if (sortBy === "next_outbound_at") return r.nextOutboundAt
    return r.lastContactAt
  }
  rows.sort((a, b) => {
    const av = pickSortValue(a)
    const bv = pickSortValue(b)
    if (!av && !bv) return 0
    if (!av) return 1
    if (!bv) return -1
    return av < bv ? -1 * dir : av > bv ? 1 * dir : 0
  })

  const totalCompanies = rows.length
  const paged = rows.slice(offset, offset + limit)

  return { companies: paged, totalCompanies, funnel }
}

const EMPTY_SALES_FUNNEL: SalesFunnel = {
  total: 0, subscribed: 0, prospect: 0, contacted: 0, visitor: 0, verified: 0, owned: 0, unlisted: 0, active: 0,
  deactivated: 0,
}

/**
 * Count of distinct companies due for outbound (any contact with
 * next_follow_up_at <= end-of-today). Powers the Sales badge in the
 * admin header — kept cheap by counting via `prospects` directly and
 * de-duping by company group key (company_id || lower(company_name) ||
 * email) so it matches how fetchSalesCompanies aggregates rows.
 */
export async function countOutboundDueCompanies(): Promise<number> {
  const supabase = createServiceRoleSupabaseClient()
  const endOfTodayIso = (() => {
    const d = new Date()
    d.setHours(23, 59, 59, 999)
    return d.toISOString()
  })()
  const { data, error } = await supabase
    .from("prospects")
    .select("email, company_id, company_name, next_follow_up_at")
    .neq("status", "removed" as never)
    .not("next_follow_up_at", "is", null)
    .lte("next_follow_up_at", endOfTodayIso)
    .limit(5000)
  if (error) {
    console.error("countOutboundDueCompanies failed", error)
    return 0
  }
  const keys = new Set<string>()
  for (const r of (data ?? []) as Array<{
    email: string
    company_id: string | null
    company_name: string | null
  }>) {
    if (r.company_id) keys.add(`cid:${r.company_id}`)
    else if (r.company_name?.trim()) keys.add(`name:${r.company_name.trim().toLowerCase()}`)
    else keys.add(`email:${r.email.toLowerCase()}`)
  }
  return keys.size
}

const STATUS_TO_APOLLO_STAGE: Record<string, string> = {
  prospect: "Prospect",
  contacted: "Contacted",
  visitor: "Visitor",
  signup: "Signup",
  company: "Created",
  active: "Listed",
}

export async function updateProspectStatus(id: string, newStatus: ProspectStatus) {
  const supabase = createServiceRoleSupabaseClient()

  const timestampField = {
    contacted: "last_email_sent_at",
    visitor: "landing_visited_at",
    signup: "signed_up_at",
    company: "company_created_at",
    active: "converted_at",
  } as Record<string, string>

  const updateData: Record<string, unknown> = { status: newStatus }
  const tsField = timestampField[newStatus]
  if (tsField) {
    updateData[tsField] = new Date().toISOString()
  }

  const { error } = await supabase
    .from("prospects")
    .update(updateData)
    .eq("id", id)

  if (error) {
    console.error("Failed to update prospect status", error)
    return { success: false, error: error.message }
  }

  // Log event
  await supabase.from("prospect_events").insert({
    prospect_id: id,
    event_type: "status_changed",
    metadata: { new_status: newStatus },
  })

  // Sync Apollo contact stage (per person). The ACCOUNT stage is owned
  // by syncCompanyToApollo's resolver — company lifecycle + funnel
  // overlay — so prospect writers never touch it directly.
  const stageName = STATUS_TO_APOLLO_STAGE[newStatus]
  const { data: prospect } = await supabase
    .from("prospects")
    .select("apollo_contact_id, company_id")
    .eq("id", id)
    .single()
  const apolloId = (prospect as any)?.apollo_contact_id
  if (stageName && apolloId) {
    try {
      await updateContactStage(apolloId, stageName)
    } catch (err) {
      console.error("Failed to sync Apollo contact stage", err)
    }
  }
  const companyId = (prospect as any)?.company_id
  if (companyId) {
    try {
      const { syncCompanyToApollo } = await import("@/lib/company-apollo-sync")
      await syncCompanyToApollo(companyId)
    } catch (err) {
      console.error("Failed to sync Apollo account stage", err)
    }
  }

  return { success: true }
}

/**
 * Fetch a single prospect with the resolvedContact join. Used by the
 * /admin/sales popup when an admin clicks "Details" on a contact in
 * the expanded contacts list — we already have a SalesContact row
 * but the popup needs the full Prospect shape (notes, country,
 * apollo_list_id, etc.).
 */
/**
 * Look up the prospect row for a given email (case-insensitive). Used
 * by /admin/companies to hydrate the Sales-history popup for a
 * company_contacts row that may or may not also live in the sales
 * funnel. Prefers 'arco' > 'invites' > 'apollo' > anything else when
 * multiple prospects share the same email — Showcase (admin-added)
 * carries the richest funnel data and matches the user's mental model
 * of the same person best. Excludes soft-removed rows.
 */
export async function findProspectByEmail(email: string): Promise<{ prospectId: string | null }> {
  if (!email) return { prospectId: null }
  const supabase = createServiceRoleSupabaseClient()
  const { data, error } = await supabase
    .from("prospects")
    .select("id, source")
    .ilike("email", email)
    .neq("status", "removed" as never)
    .limit(5)
  if (error || !data || data.length === 0) return { prospectId: null }
  const order: Record<string, number> = { arco: 0, invites: 1, apollo: 2, manual: 3 }
  const best = [...data].sort((a: any, b: any) => (order[a.source] ?? 9) - (order[b.source] ?? 9))[0]
  return { prospectId: (best as { id: string }).id }
}

/**
 * Company-level lifecycle events — Draft (created), Signup (onboarded),
 * Listed (listed_at), plus Unlisted / Deactivated when the row's
 * current status matches. Returned as synthetic `company.*`
 * ProspectEvent rows so callers can splice them into the same
 * `events` list ContactDetailBody already renders.
 *
 * Every user at the same company sees an identical set — these are
 * company events, not per-user events, and are stamped once against
 * the row. See the Companies-popup docstring for the multi-user
 * rationale.
 *
 * Unlisted / Deactivated use `updated_at` as an approximation for
 * "when this transition happened" — we don't currently persist a
 * status history table. If a company flip-flops, the timestamp is
 * only the most recent transition.
 */
export type CompanyLifecycleBundle = {
  events: ProspectEvent[]
  /** Timestamps callers may want to slot into a Lifecycle section
   *  (e.g. Companies popup). Nulls collapse when the stage hasn't
   *  been reached. */
  timestamps: {
    userSignedUp: string | null
    draft: string | null
    listed: string | null
    unlisted: string | null
    deactivated: string | null
  }
}

export async function fetchCompanyLifecycleEvents(
  companyId: string,
  authUserId?: string | null,
): Promise<CompanyLifecycleBundle> {
  if (!companyId) return { events: [], timestamps: { userSignedUp: null, draft: null, listed: null, unlisted: null, deactivated: null } }
  const supabase = createServiceRoleSupabaseClient()
  const [companyRes, userSignedUpAt] = await Promise.all([
    supabase
      .from("companies")
      .select("id, status, created_at, onboarded_at, listed_at, updated_at")
      .eq("id", companyId)
      .maybeSingle(),
    (async () => {
      if (!authUserId) return null
      const { data, error } = await supabase.auth.admin.getUserById(authUserId)
      if (error) return null
      return data?.user?.created_at ?? null
    })(),
  ])
  if (!companyRes.data) {
    return { events: [], timestamps: { userSignedUp: userSignedUpAt, draft: null, listed: null, unlisted: null, deactivated: null } }
  }
  const c = companyRes.data as {
    id: string
    status: string | null
    created_at: string | null
    onboarded_at: string | null
    listed_at: string | null
    updated_at: string | null
  }
  const events: ProspectEvent[] = []
  const mk = (kind: string, ts: string, idSuffix?: string): ProspectEvent => ({
    id: `company-${kind}-${idSuffix ?? c.id}`,
    prospect_id: "",
    event_type: kind,
    created_at: ts,
    metadata: {} as Record<string, unknown>,
  })
  if (userSignedUpAt) events.push(mk("user.signed_up", userSignedUpAt, authUserId ?? undefined))
  if (c.created_at) events.push(mk("company.draft", c.created_at))
  if (c.onboarded_at) events.push(mk("company.signup", c.onboarded_at))
  if (c.listed_at) events.push(mk("company.listed", c.listed_at))
  const unlistedAt = c.status === "unlisted" && c.updated_at ? c.updated_at : null
  const deactivatedAt = c.status === "deactivated" && c.updated_at ? c.updated_at : null
  if (unlistedAt) events.push(mk("company.unlisted", unlistedAt))
  if (deactivatedAt) events.push(mk("company.deactivated", deactivatedAt))
  return {
    events,
    timestamps: {
      userSignedUp: userSignedUpAt,
      draft: c.created_at,
      listed: c.listed_at,
      unlisted: unlistedAt,
      deactivated: deactivatedAt,
    },
  }
}

/** Build a SalesContact for a single prospect id. Same shape the
 *  /admin/sales table renders per contact, useful when /admin/companies
 *  wants to plug a person into ContactDetailBody without going through
 *  the full fetchSalesCompanies aggregation. Returns null when the
 *  prospect doesn't exist or is soft-removed. */
export async function fetchSalesContactForProspect(prospectId: string): Promise<SalesContact | null> {
  const supabase = createServiceRoleSupabaseClient()
  const { data } = await supabase
    .from("prospects")
    .select("*")
    .eq("id", prospectId)
    .neq("status", "removed" as never)
    .maybeSingle()
  if (!data) return null
  const [p] = await attachResolvedContacts(supabase, [data] as unknown as Omit<Prospect, "resolvedContact">[])
  if (!p) return null
  // Check inbound_emails for the hasInboundEmail flag ContactDetailBody
  // downstream users care about (e.g. Contacts-column Email pill).
  const { data: inbound } = await supabase
    .from("inbound_emails")
    .select("id")
    .eq("prospect_id", prospectId)
    .limit(1)
  // Same Active-override as fetchSalesCompanies: a queued sales mail
  // (stage mails included) means the machine is still working this
  // contact, whatever the contacted drip's own flag says.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: pendingRow } = await (supabase as any)
    .from("email_drip_queue")
    .select("id")
    .ilike("email", p.email)
    .is("sent_at", null)
    .is("cancelled_at", null)
    .in("template", [
      "outreach-intro", "outreach-followup", "outreach-final",
      "prospect-intro", "prospect-followup", "prospect-final",
      "new-professional-invite", "new-professional-followup", "new-professional-final",
      "visitor-nudge", "visitor-nudge-2", "verified-reminder", "owned-welcome",
        "company-live", "listed-professionals", "listed-backlink",
    ])
    .limit(1)
    .maybeSingle()
  return {
    prospectId: p.id,
    email: p.email,
    contactName: p.contact_name,
    website: (p as any).website ?? null,
    source: p.source,
    status: p.status,
    phone: (p as any).phone ?? null,
    // Zie de toelichting bij het zusje hierboven: lege wachtrij maakt
    // van een opgeslagen 'active' een Finished.
    sequenceStatus: pendingRow ? "active"
      : (p as any).replied_at ? "replied"
      : p.sequence_status === "active" ? "finished"
      : p.sequence_status,
    emailsSent: p.emails_sent ?? 0,
    emailsDelivered: p.emails_delivered ?? 0,
    emailsOpened: p.emails_opened ?? 0,
    emailsClicked: p.emails_clicked ?? 0,
    lastEmailSentAt: p.last_email_sent_at,
    lastEmailOpenedAt: p.last_email_opened_at,
    lastEmailClickedAt: p.last_email_clicked_at,
    unsubscribedAt: (p as any).unsubscribed_at ?? null,
    bouncedAt: (p as any).bounced_at ?? null,
    complainedAt: (p as any).complained_at ?? null,
    notInterestedAt: (p as any).not_interested_at ?? null,
    statusChangedAt: (p as any).status_changed_at ?? null,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    refCode: p.ref_code,
    resolvedContact: p.resolvedContact,
    lastOutboundAt: (p as any).last_outbound_at ?? null,
    nextFollowUpAt: (p as any).next_follow_up_at ?? null,
    hasInboundEmail: (inbound?.length ?? 0) > 0,
  }
}

export async function fetchProspectById(prospectId: string): Promise<Prospect | null> {
  const supabase = createServiceRoleSupabaseClient()
  const { data, error } = await supabase
    .from("prospects")
    .select("*")
    .eq("id", prospectId)
    .maybeSingle()

  if (error || !data) {
    if (error) console.error("Failed to fetch prospect by id", error)
    return null
  }
  const [withContact] = await attachResolvedContacts(supabase, [data] as unknown as Omit<Prospect, "resolvedContact">[])
  if (!withContact) return null
  // Company lifecycle status rides along so the Contact Card can show
  // the track the contact is in (Showcase vs plain Outreach) even
  // before any sequence step exists.
  let companyStatus: string | null = null
  // Subscribed rides along the same way, from the same helper the Sales
  // table and /companies use — so the card's pill cannot contradict the
  // row the admin clicked to open it.
  let subscribedAt: string | null = null
  if ((withContact as { company_id?: string | null }).company_id) {
    const companyId = (withContact as { company_id: string }).company_id
    const [{ data: companyRow }, subscribedSince] = await Promise.all([
      supabase
        .from("companies")
        .select("status")
        .eq("id", companyId)
        .maybeSingle(),
      getSubscribedSince(),
    ])
    companyStatus = (companyRow?.status as string | null) ?? null
    subscribedAt = subscribedSince.get(companyId) ?? null
  }
  // Signup honesty: signed_up_at stamps when the auth user is CREATED —
  // which is code-SEND (signUpWithOtpAction pre-creates), i.e. only
  // "Signup Started" on the user ladder. Whether the account ever
  // verified (a first session exists) decides which divider the
  // timeline shows: "signed up" vs "signup started".
  let signupVerified: boolean | null = null
  const linkedUserId = (withContact as { user_id?: string | null }).user_id
  if (linkedUserId && (withContact as { signed_up_at?: string | null }).signed_up_at) {
    const { data: authUser } = await supabase.auth.admin.getUserById(linkedUserId)
    signupVerified = authUser?.user ? Boolean(authUser.user.last_sign_in_at) : null
  }
  return { ...withContact, companyStatus, signupVerified, subscribedAt } as Prospect & { companyStatus: string | null }
}

export async function fetchProspectEvents(prospectId: string) {
  const supabase = createServiceRoleSupabaseClient()

  // Pull automated events from prospect_events and manual outbound rows
  // from outbound_contact_log in parallel; merge into a single timeline
  // sorted by created_at DESC. Manual rows surface under event_type
  // "manual." + kind so the popup renderer can branch on it.
  const [eventsRes, logRes] = await Promise.all([
    supabase
      .from("prospect_events")
      .select("*")
      .eq("prospect_id", prospectId)
      .order("created_at", { ascending: false }),
    supabase
      .from("outbound_contact_log")
      .select("id, prospect_id, kind, outcome, subject, body, created_at, created_by, profiles:profiles!created_by(first_name, last_name)")
      .eq("prospect_id", prospectId)
      .order("created_at", { ascending: false }),
  ])

  if (eventsRes.error) {
    console.error("Failed to fetch prospect events", eventsRes.error)
    return { events: [] as ProspectEvent[], error: eventsRes.error.message }
  }
  if (logRes.error) {
    console.error("Failed to fetch outbound contact log", logRes.error)
  }

  const autoEvents = (eventsRes.data ?? []) as ProspectEvent[]
  const logRows = (logRes.data ?? []) as Array<{
    id: string
    prospect_id: string
    kind: string
    outcome: string | null
    /** Alleen bij kind='email': de onderwerpregel. Zie migratie 286 —
     *  daarvoor stond het onderwerp in `body` en bleef de mailtekst
     *  nergens. */
    subject: string | null
    body: string | null
    created_at: string
    created_by: string | null
    profiles: { first_name: string | null; last_name: string | null } | Array<{ first_name: string | null; last_name: string | null }> | null
  }>

  const manualEvents: ProspectEvent[] = logRows.map((r) => {
    const prof = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles
    const author =
      prof
        ? [prof.first_name, prof.last_name].filter(Boolean).join(" ").trim() || null
        : null
    return {
      id: `outbound-${r.id}`,
      prospect_id: r.prospect_id,
      event_type: `manual.${r.kind}`,
      metadata: {
        log_id: r.id,
        outcome: r.outcome,
        subject: r.subject,
        body: r.body,
        author,
      } as Record<string, unknown>,
      created_at: r.created_at,
    }
  })

  const merged = [...autoEvents, ...manualEvents].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )

  return { events: merged }
}

export type InboundEmailForProspect = {
  id: string
  from_email: string | null
  from_name: string | null
  subject: string | null
  snippet: string | null
  body_text: string | null
  received_at: string
  status: string | null
  /** Text of the admin's reply, stamped by inbox/actions.ts when the
   *  Respond popup is submitted. Used to hydrate the `admin_replied`
   *  prospect_event's expand body without a second round-trip. */
  replied_text: string | null
  replied_at: string | null
}

/**
 * Pull the inbound_emails linked to this prospect. Powers the "email
 * received" rows in the contact popup's Activity feed so the rep sees
 * every reply the prospect sent (not just the funnel-level `replied`
 * prospect_event). Newest first.
 *
 * Matcher unions two paths so we don't miss replies the Gmail sync
 * failed to link:
 *   - prospect_id = this prospect (the ideal, sync-set path)
 *   - lower(from_email) = lower(prospect.email) (fallback for
 *     unlinked-but-clearly-matching rows)
 * Deduped by id so a row satisfying both conditions counts once.
 */
export async function fetchProspectInboundEmails(
  prospectId: string,
  /** Every known address for the contact (primary + aliases). Inbound
   *  rows link to whichever prospect row matched at sync time — an
   *  alias's reply was linked to the alias's own prospect row and never
   *  surfaced on the primary card (Grego, May 5). Matching by all
   *  addresses closes that gap. */
  contactEmails?: string[],
): Promise<{ emails: InboundEmailForProspect[]; error?: string }> {
  const supabase = createServiceRoleSupabaseClient()

  const { data: prospect } = await supabase
    .from("prospects")
    .select("email")
    .eq("id", prospectId)
    .maybeSingle()
  const prospectEmail = prospect?.email?.toLowerCase() ?? null

  const filters = [`prospect_id.eq.${prospectId}`]
  const allEmails = new Set<string>()
  if (prospectEmail) allEmails.add(prospectEmail)
  for (const e of contactEmails ?? []) {
    const trimmed = e.trim().toLowerCase()
    if (trimmed) allEmails.add(trimmed)
  }
  for (const e of allEmails) filters.push(`from_email.eq.${e}`)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("inbound_emails")
    .select("id, from_email, from_name, subject, snippet, body_text, received_at, status, replied_text, replied_at")
    .or(filters.join(","))
    .order("received_at", { ascending: false })
  if (error) {
    console.error("Failed to fetch inbound emails for prospect", error)
    return { emails: [], error: error.message }
  }

  // Dedupe: a row matching both conditions comes back twice from the OR.
  const seen = new Set<string>()
  const emails: InboundEmailForProspect[] = []
  for (const row of (data ?? []) as InboundEmailForProspect[]) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    emails.push(row)
  }
  return { emails }
}

export async function deleteProspect(id: string) {
  const supabase = createServiceRoleSupabaseClient()

  const { error } = await supabase
    .from("prospects")
    .delete()
    .eq("id", id)

  if (error) {
    console.error("Failed to delete prospect", error)
    return { success: false, error: error.message }
  }

  return { success: true }
}

/**
 * Soft-remove a prospect from the funnel. Sets status='removed' and
 * cancels any pending drip rows so a removed contact doesn't keep
 * receiving follow-ups. The underlying row is kept so re-imports
 * (Apollo cron, invite resync) can resurface the same email without
 * losing engagement history.
 */
/**
 * Toggle "Not interested" — a sequence end-state like bounced or
 * unsubscribed: the sequence is over, no follow-ups go out (the
 * isOptedOutOfMarketing gate reads not_interested_at), and the row is
 * excluded from the call list. Amber, undoable — a polite decline, not
 * a deliverability problem. Keeps the funnel status and full history.
 */
export async function markProspectNotInterested(prospectId: string, value: boolean) {
  const supabase = createServiceRoleSupabaseClient()

  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, company_id, sequence_status")
    .eq("id", prospectId)
    .single()

  if (!prospect) return { success: false, error: "Prospect not found" }

  const update: Record<string, unknown> = { not_interested_at: value ? new Date().toISOString() : null }
  if (value && prospect.sequence_status === "active") update.sequence_status = "finished"

  const { error } = await supabase
    .from("prospects")
    .update(update as never)
    .eq("id", prospectId)

  if (error) return { success: false, error: error.message }

  if (value && prospect.company_id) {
    try {
      const { cancelPendingDripRows } = await import("@/lib/drip-queue")
      await cancelPendingDripRows(supabase, { companyId: prospect.company_id, reason: "manual" })
    } catch (err) {
      console.error("Failed to cancel drip rows for not-interested prospect", err)
    }
  }

  await supabase.from("prospect_events").insert({
    prospect_id: prospectId,
    event_type: "status_changed",
    event_source: "admin",
    metadata: { trigger: value ? "marked_not_interested" : "not_interested_cleared" },
  })

  return { success: true }
}

export async function removeProspectFromFunnel(prospectId: string) {
  const supabase = createServiceRoleSupabaseClient()

  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, company_id, status")
    .eq("id", prospectId)
    .single()

  if (!prospect) return { success: false, error: "Prospect not found" }

  const { error } = await supabase
    .from("prospects")
    // Cast — 'removed' is in the live enum (migration 152) but the auto-
    // generated types lag behind.
    .update({ status: "removed", sequence_status: "finished" } as never)
    .eq("id", prospectId)

  if (error) {
    console.error("Failed to remove prospect from funnel", error)
    return { success: false, error: error.message }
  }

  if (prospect.company_id) {
    try {
      const { cancelPendingDripRows } = await import("@/lib/drip-queue")
      await cancelPendingDripRows(supabase, {
        companyId: prospect.company_id,
        reason: "manual",
      })
    } catch (err) {
      console.error("[removeProspectFromFunnel] Failed to cancel pending drip rows", err)
    }
  }

  await supabase.from("prospect_events").insert({
    prospect_id: prospectId,
    event_type: "removed_from_funnel",
    metadata: { previous_status: prospect.status },
  })

  return { success: true }
}

// ─── Arco & Invite prospect sync ────────────────────────────────────────────

/**
 * Sync prospected companies (source: arco) and invited companies (source: invites)
 * into the prospects table. Called on page load.
 */
export async function syncPlatformProspects() {
  const supabase = createServiceRoleSupabaseClient()

  // 1. Sync prospected companies (status = 'prospected') → source 'arco'
  const { data: prospectedCompanies } = await supabase
    .from("companies")
    .select("id, name, email, city, slug")
    .eq("status", "prospected" as any)
    .is("owner_id", null)

  for (const company of prospectedCompanies ?? []) {
    // ANY existing contact (outreach, apollo, manual) already represents
    // this company in the Sales table — promoting it to showcase must
    // not mint a synthetic empty-email 'arco' contact next to the real
    // one. The synthetic row exists only for companies that entered the
    // funnel AS showcases, with no outreach history.
    const { data: existing } = await supabase
      .from("prospects")
      .select("id")
      .eq("company_id", company.id)
      .limit(1)
      .maybeSingle()

    if (!existing) {
      const { count } = await supabase
        .from("company_outreach" as any)
        .select("id", { count: "exact", head: true })
        .eq("company_id", company.id)

      const emailsSent = count ?? 0

      await supabase.from("prospects").insert({
        email: company.email ?? "",
        contact_name: null,
        company_name: company.name,
        city: company.city ?? null,
        source: "arco",
        status: "prospect",
        sequence_status: emailsSent > 0 ? "finished" : "not_started",
        emails_sent: emailsSent,
        emails_delivered: emailsSent,
        company_id: company.id,
        ref_code: company.slug ?? company.id,
      })
    }
  }

  // 2. Sync invited companies (from project_professionals, not project owner, no company owner)
  // Order by created_at DESC so the first row per company is the most recent
  // invite — we carry its project_id onto the prospect so startProspectSequence
  // has context for the invite email.
  const { data: invitedPros } = await supabase
    .from("project_professionals")
    .select("company_id, project_id, invited_email, status, created_at, companies(id, name, email, city, slug, owner_id)")
    .eq("is_project_owner", false)
    .not("company_id", "is", null)
    .order("created_at", { ascending: false })

  const invitedByCompany = new Map<string, { email: string; companyName: string; city: string | null; slug: string | null; inviteCount: number; hasSentEmail: boolean; latestProjectId: string | null }>()

  for (const pp of invitedPros ?? []) {
    const company = (pp as any).companies
    if (!company || company.owner_id) continue
    const key = company.id as string
    const prev = invitedByCompany.get(key)
    const isSent = pp.status !== "invited" // if status moved past invited, email was sent
    if (prev) {
      prev.inviteCount++
      if (isSent) prev.hasSentEmail = true
    } else {
      invitedByCompany.set(key, {
        email: pp.invited_email ?? company.email ?? "",
        companyName: company.name,
        city: company.city ?? null,
        slug: company.slug ?? null,
        inviteCount: 1,
        hasSentEmail: isSent,
        latestProjectId: pp.project_id ?? null,
      })
    }
  }

  for (const [companyId, info] of invitedByCompany) {
    if (!info.email) continue
    const { data: existing } = await supabase
      .from("prospects")
      .select("id, project_id")
      .eq("company_id", companyId)
      .eq("source", "invites")
      .maybeSingle()

    if (!existing) {
      await supabase.from("prospects").insert({
        email: info.email,
        contact_name: null,
        company_name: info.companyName,
        city: info.city,
        source: "invites",
        // An invite email IS first contact — same funnel stage as an
        // outreach intro. Only never-emailed invites start at 'prospect'.
        status: info.hasSentEmail ? "contacted" : "prospect",
        sequence_status: info.hasSentEmail ? "finished" : "not_started",
        emails_sent: info.hasSentEmail ? info.inviteCount : 0,
        emails_delivered: info.hasSentEmail ? info.inviteCount : 0,
        company_id: companyId,
        project_id: info.latestProjectId,
        ref_code: info.slug ?? companyId,
      })
    } else if (!existing.project_id && info.latestProjectId) {
      // Backfill project_id onto existing prospect rows that pre-date the
      // project_id sync — so startProspectSequence has context.
      await supabase
        .from("prospects")
        .update({ project_id: info.latestProjectId })
        .eq("id", existing.id)
    }
  }

  // 3. Remove invited prospects where company no longer has any invites
  const { data: inviteProspects } = await supabase
    .from("prospects")
    .select("id, company_id")
    .eq("source", "invites")

  for (const p of inviteProspects ?? []) {
    if (!p.company_id) continue
    const { count } = await supabase
      .from("project_professionals")
      .select("id", { count: "exact", head: true })
      .eq("company_id", p.company_id)
      .eq("is_project_owner", false)

    if (!count || count === 0) {
      await supabase.from("prospects").delete().eq("id", p.id)
    }
  }

  // 4. Link Apollo prospects to claimed companies by email-domain match.
  // Apollo contacts are created before the target signs up on Arco; when a
  // matching company later appears (owner_id set = Draft or Listed), wire
  // the prospect row to it so the admin/sales Company column renders the
  // logo/services/city and we can jump straight to the company page.
  //
  // Free-mail domains (gmail, outlook, etc.) are skipped — matching by a
  // shared @gmail.com would collapse unrelated companies into one row.
  const FREE_EMAIL_DOMAINS = new Set([
    "gmail.com", "googlemail.com",
    "outlook.com", "hotmail.com", "hotmail.nl", "live.com", "live.nl",
    "yahoo.com", "yahoo.nl", "icloud.com", "me.com",
    "proton.me", "protonmail.com",
    "ziggo.nl", "kpn.nl", "kpnmail.nl", "planet.nl", "home.nl",
  ])
  const stripHost = (raw: string | null | undefined): string | null => {
    if (!raw) return null
    const cleaned = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0]
    return cleaned || null
  }

  const { data: unlinkedApollo } = await supabase
    .from("prospects")
    .select("id, email, company_id")
    .eq("source", "apollo")
    .is("company_id", null)

  if (unlinkedApollo && unlinkedApollo.length > 0) {
    const domainToProspects = new Map<string, string[]>()
    for (const p of unlinkedApollo) {
      const dom = p.email?.includes("@") ? p.email.split("@").pop()?.toLowerCase() ?? null : null
      if (!dom || FREE_EMAIL_DOMAINS.has(dom)) continue
      const bucket = domainToProspects.get(dom) ?? []
      bucket.push(p.id)
      domainToProspects.set(dom, bucket)
    }

    if (domainToProspects.size > 0) {
      const { data: claimedCompanies } = await supabase
        .from("companies")
        .select("id, name, domain, owner_id, status, created_at")
        .not("owner_id", "is", null)
        .not("domain", "is", null)

      // Link only — the status mirror runs in step 5 below, over ALL
      // linked rows, not just the ones this tick happens to link.
      for (const company of claimedCompanies ?? []) {
        const dom = stripHost(company.domain)
        if (!dom) continue
        const prospectIds = domainToProspects.get(dom)
        if (!prospectIds?.length) continue
        for (const id of prospectIds) {
          await supabase
            .from("prospects")
            .update({ company_id: company.id, company_name: company.name } as any)
            .eq("id", id)
        }
      }
    }
  }

  // 5. Mirror company truth onto every linked contact row. From
  // Verified on, the COMPANY is the source of truth and the prospect
  // ladder mirrors it — both directions: listed→active, owned→owned,
  // unlisted→unlisted (the one demotion: a listed company whose page
  // went dark must stop reading "Listed" on Sales). The mirror lands
  // on the owner's row when we can match it, else on the furthest row;
  // domain-mates keep their own stage — they carry the company link,
  // not the conversion. Runs on every cron tick over ALL linked rows,
  // so drift from any source (claims from uncontacted addresses,
  // DB-trigger status flips, admin edits) heals within the hour.
  {
    const STATUS_ORDER: Record<string, number> = {
      prospect: 0, contacted: 1, visitor: 2, verified: 3, owned: 4, unlisted: 5, active: 6,
    }
    const MIRROR_FLOOR = STATUS_ORDER.verified

    const { data: claimedCompanies } = await supabase
      .from("companies")
      .select("id, name, owner_id, status, created_at")
      .not("owner_id", "is", null)
      .in("status", ["owned", "listed", "unlisted"])
    const companies = claimedCompanies ?? []
    if (companies.length === 0) return

    const { data: linkedRows } = await supabase
      .from("prospects")
      .select("id, email, status, company_id, company_created_at, converted_at")
      .in("company_id", companies.map((c) => c.id))
    const rowsByCompany = new Map<string, NonNullable<typeof linkedRows>>()
    for (const r of linkedRows ?? []) {
      if (!r.company_id || r.status === "removed") continue
      const bucket = rowsByCompany.get(r.company_id) ?? []
      bucket.push(r)
      rowsByCompany.set(r.company_id, bucket)
    }

    const ownerIdsNeeded = new Set(
      companies
        .map((c) => c.owner_id)
        .filter((v): v is string => typeof v === "string" && v.length > 0),
    )
    const ownerEmailByUserId = new Map<string, string>()
    if (ownerIdsNeeded.size > 0) {
      const perPage = 200
      let page = 1
      while (ownerIdsNeeded.size > 0) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
        if (error) break
        const users = data?.users ?? []
        if (users.length === 0) break
        for (const u of users) {
          if (ownerIdsNeeded.has(u.id) && u.email) {
            ownerEmailByUserId.set(u.id, u.email.toLowerCase())
            ownerIdsNeeded.delete(u.id)
          }
        }
        if (users.length < perPage) break
        page++
      }
    }

    for (const company of companies) {
      const rows = rowsByCompany.get(company.id) ?? []
      if (rows.length === 0) continue

      const targetStatus =
        company.status === "listed" ? "active"
        : company.status === "unlisted" ? "unlisted"
        : "owned"
      const targetRank = STATUS_ORDER[targetStatus]
      const createdAt = company.created_at as string
      const ownerEmail = company.owner_id ? ownerEmailByUserId.get(company.owner_id) ?? null : null

      // Only the owner's OWN row carries the conversion — their claim
      // is a fact about them as a person. Colleagues keep their own
      // outreach stage; the company-level truth reaches the Sales row
      // via the claimedCompany join (companyRowStatus), not by
      // promoting a contact who never converted. When the owner has no
      // prospect row, no contact row moves at all.
      const mirrorRow = rows.find((r) => ownerEmail && r.email && ownerEmail === r.email.toLowerCase()) ?? null

      for (const row of rows) {
        const currentRank = STATUS_ORDER[row.status ?? ""] ?? -1
        const isMirror = row.id === mirrorRow?.id
        const updates: Record<string, unknown> = {}
        // Promote toward the company stage; demote only within the
        // mirror zone (≥ Verified) so pre-claim outreach stages are
        // never touched by a company regression.
        if (isMirror && targetRank > currentRank) updates.status = targetStatus
        if (isMirror && currentRank >= MIRROR_FLOOR && currentRank > targetRank) updates.status = targetStatus
        if (!row.company_created_at) updates.company_created_at = createdAt
        if (isMirror && targetStatus === "active" && !row.converted_at) {
          updates.converted_at = createdAt
        }
        if (Object.keys(updates).length === 0) continue
        await supabase.from("prospects").update(updates as any).eq("id", row.id)
      }
    }
  }
}

/**
 * Add a contact to a company by hand.
 *
 * Every other prospect row is minted by a machine — the Apollo sync,
 * the invite dispatcher, or the showcase promotion's one synthetic row
 * per company. All three of those stop at the FIRST contact
 * (`if (!existing)`), so a firm that already had one could never gain a
 * colleague unless Apollo happened to supply them. That was fine while
 * a company could hold only one sequence; since migration 273 each
 * contact holds their own, and being able to add one is the other half
 * of that.
 *
 * TWO FIELDS, because the rest is already known:
 *
 *   * the CHANNEL is not asked, because it is not stored. A new name at
 *     a showcased firm belongs in the same pitch as everyone else
 *     there, and resolveEffectiveTrack reads that from the COMPANY at
 *     send time. Asking would invite the one answer that makes the row
 *     inconsistent with its own company.
 *   * the STATUS is 'prospect', the column default. Not 'contacted',
 *     however far along the colleagues are: this person has not been
 *     mailed, and since today that is exactly what contacted means.
 */
export async function createProspectContact(input: {
  companyId: string
  email: string
  contactName?: string | null
}): Promise<{ success: boolean; error?: string; email?: string }> {
  const supabase = createServiceRoleSupabaseClient()

  const email = input.email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: "That doesn't look like an email address" }
  }

  const { data: company } = await supabase
    .from("companies")
    .select("id, name, city, status")
    .eq("id", input.companyId)
    .maybeSingle()
  if (!company) return { success: false, error: "Company not found" }

  const { data: siblings } = await supabase
    .from("prospects")
    .select("email")
    .eq("company_id", input.companyId)

  const rows = (siblings ?? []) as Array<{ email: string | null }>
  if (rows.some((r) => (r.email ?? "").toLowerCase() === email)) {
    return { success: false, error: "That address is already a contact at this company" }
  }

  const { error } = await supabase.from("prospects").insert({
    email,
    contact_name: input.contactName?.trim() || null,
    company_name: company.name,
    city: company.city ?? null,
    company_id: company.id,
    // 'manual', NOT the colleagues' source. Source records where a
    // contact CAME FROM, and this one came from an admin typing it in —
    // inheriting 'apollo' would file a hand-added name as something
    // Apollo delivered. The two questions got conflated because the
    // thing that genuinely should follow the colleagues is the TRACK,
    // and that is resolved from the company at send time by
    // resolveEffectiveTrack, not stored here.
    source: "manual",
    // status defaults to 'prospect'; sequence_status to not_started.
    //
    // NO ref_code. It carries a UNIQUE index, and the obvious value —
    // the company slug — is already taken at any firm whose synthetic
    // showcase row holds it: adding a second contact to 123DV failed
    // outright because info@123dv.nl had claimed '123dv' in April. Null
    // is the normal state anyway, on 3,463 of 3,575 prospects; only the
    // synthetic rows carry one, and only because they are the sole
    // contact at their company.
  } as never)

  if (error) {
    if ((error as { code?: string }).code === "23505") {
      // Name the constraint rather than guessing. This used to report
      // every unique violation as a duplicate address, which sent
      // somebody looking at an address that was never the problem.
      const detail = `${(error as { message?: string }).message ?? ""} ${(error as { details?: string }).details ?? ""}`
      if (detail.includes("ref_code")) {
        return { success: false, error: "Referral code already taken — that's an Arco bug, not your input" }
      }
      return { success: false, error: "That address is already in the funnel under this channel" }
    }
    return { success: false, error: error.message }
  }

  return { success: true, email }
}

/** Which of the three pitches a contact belongs in. */
type SequenceTrack = "invites" | "apollo" | "arco"

/**
 * WHICH PITCH DOES THIS CONTACT GET?
 *
 * `prospects.source` records where the contact came FROM, which is not
 * the same question. A cold Apollo contact at a company we have since
 * built a showcase page for must get the showcase story — their page
 * already exists, so the cold "Arco exists, come and look" intro is
 * simply the wrong mail.
 *
 * This rule lived inside startProspectSequence and nowhere else, so
 * resume and restart both carried on with the cold track after an
 * upgrade: stats architecten was promoted to showcase and resuming
 * Ralph's sequence still re-queued the Outreach follow-ups. One
 * question, three answers, one of them informed.
 */
async function resolveEffectiveTrack(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  prospect: { source: string | null; company_id: string | null },
): Promise<SequenceTrack> {
  // Invite is the one track the source really does decide: it carries a
  // project credit, which is a fact about how this contact arrived and
  // nothing about the company can override it.
  if (prospect.source === "invites") return "invites"

  // Everything else is decided by the COMPANY, not by the source
  // string. A showcased firm has a page, so the showcase pitch is the
  // one that works; a firm without one can only be sent the cold
  // outreach pitch, whose links point at a landing page rather than at
  // a company page that does not exist.
  //
  // Reading the source here instead is what broke when hand-added
  // contacts arrived: they carry source 'manual', which matched neither
  // branch and fell through to the showcase pitch regardless of whether
  // the company had a page.
  if (prospect.company_id) {
    const { data: companyRow } = await supabase
      .from("companies")
      .select("status")
      .eq("id", prospect.company_id)
      .maybeSingle()
    if (companyRow?.status === "prospected") return "arco"
  }

  // No company, or a company that was never showcased. 'arco' rows are
  // the synthetic ones syncPlatformProspects mints for showcased firms,
  // so they keep their track; everything else gets the cold pitch.
  return prospect.source === "arco" ? "arco" : "apollo"
}

/**
 * Which track the queued mail actually belongs to, read from the queue
 * rather than from `source`.
 *
 * Needed because the answer above can CHANGE under a running sequence.
 * Comparing it to `source` would be wrong in both directions: after a
 * restart on the showcase track the rows are prospect-*, while source
 * stays 'apollo' forever — so source would report a switch on every
 * later resume and restart the sequence again and again.
 *
 * Null when nothing has ever been queued for this contact.
 */
async function currentQueuedTrack(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  prospect: { email: string; company_id: string | null },
): Promise<SequenceTrack | null> {
  let query = supabase
    .from("email_drip_queue")
    .select("template")
    .order("created_at", { ascending: false })
    .limit(20)
  query = prospect.company_id
    ? query.eq("company_id", prospect.company_id)
    : query.ilike("email", prospect.email)
  const { data: rows } = await query
  for (const row of (rows ?? []) as Array<{ template: string }>) {
    if (row.template.startsWith("outreach-")) return "apollo"
    if (row.template.startsWith("prospect-")) return "arco"
    if (row.template.startsWith("new-professional-")) return "invites"
  }
  return null
}

/**
 * Start prospect sequence — branches on the EFFECTIVE track (see
 * resolveEffectiveTrack), not on the stored source:
 *   - 'invites' → the new-professional invite sequence via the
 *     dispatcher, with the project + inviter context the prospect was
 *     originally tagged on.
 *   - 'apollo'  → the cold Outreach sequence.
 *   - 'arco'    → the Showcase sequence (a page we built).
 * All three schedule every step into the drip queue.
 */
export async function startProspectSequence(prospectId: string) {
  const supabase = createServiceRoleSupabaseClient()

  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, email, company_id, company_name, contact_name, source, emails_sent, emails_delivered, project_id")
    .eq("id", prospectId)
    .single()

  if (!prospect) return { success: false, error: "Prospect not found" }

  // Start betekent start. Loopt er al een reeks, dan is nog een keer
  // drukken een vergissing en geen opdracht — Restart vervangt, Start
  // niet. Zonder deze poort leverde twee keer klikken twee volledige
  // sets mails op; zie retirePendingSequence voor waarom de
  // unique-index dat niet ving.
  const alreadyQueued = await pendingSequenceMail(supabase, prospect.email)
  if (alreadyQueued) {
    return {
      success: false,
      error: `A sequence is already queued for this contact — ${alreadyQueued.template} goes out ${new Date(alreadyQueued.send_at).toLocaleDateString("nl-NL")}. Use Restart to replace it.`,
    }
  }

  // Set sequence to active up front; rolled back to not_started if the send fails.
  await supabase.from("prospects").update({ sequence_status: "active" }).eq("id", prospectId)

  // Exception-safety: a THROW inside a dispatch branch (network error,
  // provider rejection surfaced as an exception rather than a
  // success:false) previously left the optimistic 'active' stranded
  // with nothing queued — the caller's catch saw the error but this
  // function's rollback never ran (bas@ceipps.nl, Aug 13).
  try {

  const track = await resolveEffectiveTrack(supabase, prospect)

  // ── Invite-source prospects: fire the new-professional sequence ──
  if (track === "invites") {
    if (!prospect.company_id) {
      await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
      return { success: false, error: "No linked company" }
    }
    if (!prospect.project_id) {
      await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
      return { success: false, error: "Invite prospect has no linked project" }
    }
    const { dispatchProfessionalInvite } = await import("@/lib/invites/dispatch-professional-invite")
    const result = await dispatchProfessionalInvite(supabase, {
      recipientEmail: prospect.email,
      projectId: prospect.project_id,
      inviterName: "Project owner",
      recipientCompanyId: prospect.company_id,
    })
    if (!result.success) {
      await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
      return { success: false, error: result.reason ?? "Failed to send invite email" }
    }
    // The dispatcher sets sequence_status; the counters, the status and
    // the email_sent event follow the real send, in process-drip-queue.
    // This used to log an email_sent event here, which dated the send to
    // the moment of enrolment.
    return { success: true }
  }

  // ── Apollo-source prospects: fire the Outreach (cold) drip ──
  // Unlike arco/invites, company_id is OPTIONAL here — Apollo cold
  // contacts often aren't linked to a marketplace companies row yet.
  //
  // The showcase override that used to sit here moved into
  // resolveEffectiveTrack, so resume and restart apply it too.
  if (track === "apollo") {
    // Dezelfde poort als in de cron, zodat een knop op /admin/sales de
    // pauze niet per ongeluk opheft. Alleen de KOUDE baan: showcase
    // valt hierboven in de arco-tak en start gewoon door.
    const { COLD_OUTREACH_PAUSED, COLD_OUTREACH_PAUSE_REASON } = await import("@/lib/outreach/cold-pause")
    if (COLD_OUTREACH_PAUSED) {
      await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
      return { success: false, error: COLD_OUTREACH_PAUSE_REASON }
    }
    const { dispatchOutreachIntro } = await import("@/lib/outreach/dispatch-outreach-intro")
    const firstName =
      (prospect.contact_name as string | null)?.trim().split(/\s+/)[0]
      || prospect.email.split("@")[0]
    const companyName = (prospect.company_name as string | null)?.trim() || prospect.email.split("@")[1] || "your firm"
    const result = await dispatchOutreachIntro(supabase, {
      email: prospect.email,
      firstName,
      companyName,
      companyId: prospect.company_id,
    })
    if (!result.success) {
      await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
      return { success: false, error: result.error }
    }
    // Only the sequence state. The counters, last_email_sent_at, the
    // flip to 'contacted' and the email_sent event all belong to the
    // moment the intro LEAVES, which is now process-drip-queue's job —
    // stamping them here put a contact in the Contacted bucket, with a
    // contact date, before any mail existed.
    await supabase.from("prospects").update({ sequence_status: "active" }).eq("id", prospectId)
    if (prospect.company_id) {
      try {
        const { syncCompanyToApollo } = await import("@/lib/company-apollo-sync")
        await syncCompanyToApollo(prospect.company_id)
      } catch (err) {
        console.error("Failed to sync Apollo account stage after outreach start", err)
      }
    }
    return { success: true, warning: result.warning }
  }

  // ── Arco-source prospects: fire the original Showcase outreach ──
  if (!prospect.company_id) {
    await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
    return { success: false, error: "No linked company" }
  }
  const { sendProspectEmailAction } = await import("@/app/admin/companies/actions")
  const result = await sendProspectEmailAction({
    companyId: prospect.company_id,
    emailTo: prospect.email,
  })

  if (!result.success) {
    await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
    return { success: false, error: result.error }
  }

  // Sequence active — the three steps are scheduled. Counters, contact
  // date, the flip to 'contacted' and the email_sent event are stamped
  // by process-drip-queue when the intro actually goes out.
  await supabase.from("prospects").update({ sequence_status: "active" }).eq("id", prospectId)

  try {
    const { syncCompanyToApollo } = await import("@/lib/company-apollo-sync")
    await syncCompanyToApollo(prospect.company_id)
  } catch (err) {
    console.error("Failed to sync Apollo account stage after showcase start", err)
  }

  return { success: true, warning: result.warning }
  } catch (err) {
    await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Snooze a row out of today's call list: schedules the next outbound
 *  a week out, which both removes it from the queue (future
 *  next_follow_up_at = deliberately scheduled) and resurfaces it as
 *  tier-1 "Follow-up due" when the date arrives. */
export async function skipCallListProspect(prospectId: string) {
  const supabase = createServiceRoleSupabaseClient()
  const next = new Date(Date.now() + 7 * 86_400_000).toISOString()
  const { error } = await supabase
    .from("prospects")
    .update({ next_follow_up_at: next } as never)
    .eq("id", prospectId)
  if (error) return { success: false as const, error: error.message }
  await supabase.from("prospect_events").insert({
    prospect_id: prospectId,
    event_type: "call_list_skipped",
    metadata: { next_follow_up_at: next },
  })
  return { success: true as const, nextFollowUpAt: next }
}

/**
 * Update prospect email and sync to company record
 */
export async function updateProspectEmail(prospectId: string, newEmail: string) {
  const supabase = createServiceRoleSupabaseClient()

  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, company_id, source")
    .eq("id", prospectId)
    .single()

  if (!prospect) return { success: false, error: "Prospect not found" }

  const { error: updateError } = await supabase.from("prospects").update({ email: newEmail }).eq("id", prospectId)

  if (updateError) {
    console.error("Failed to update prospect email", updateError)
    return { success: false, error: updateError.message || "Failed to update email" }
  }

  // Sync to companies table for Arco source
  if (prospect.source === "arco" && prospect.company_id) {
    await supabase.from("companies").update({ email: newEmail }).eq("id", prospect.company_id)
  }

  return { success: true }
}

/**
 * Pause a prospect sequence.
 *
 * PR 5 of the drip pipeline: this used to only flip prospects.sequence_status
 * to 'paused' without touching email_drip_queue, which meant pausing in the
 * UI didn't actually stop the next drip from going out. Now also cancels
 * any pending drip rows for the prospect's company so a paused sequence
 * is actually paused. Cancellation is non-fatal — pausing the prospect
 * row succeeds even if no drip rows match (e.g. for prospects whose
 * intro went out before PR 3 enqueued any followups).
 */
export async function pauseProspectSequence(prospectId: string) {
  const supabase = createServiceRoleSupabaseClient()
  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, email, company_id, sequence_status")
    .eq("id", prospectId)
    .single()

  if (!prospect) return { success: false, error: "Prospect not found" }
  if (prospect.sequence_status !== "active" && prospect.sequence_status !== "finished") {
    return { success: false, error: "Sequence is not active" }
  }

  await supabase.from("prospects").update({ sequence_status: "paused" }).eq("id", prospectId)

  // Cancel by both selectors so Apollo/Outreach prospects without a
  // company_id (cold contacts not yet linked to a marketplace company)
  // still get their pending drips paused. cancelPendingDripRows OR's
  // the selectors and dedupes already-cancelled rows, so passing both
  // is safe for the common case where company_id is set.
  try {
    const { cancelPendingDripRows } = await import("@/lib/drip-queue")
    await cancelPendingDripRows(supabase, {
      companyId: prospect.company_id ?? undefined,
      email: prospect.email,
      reason: "paused",
    })
  } catch (err) {
    console.error("[pauseProspectSequence] Failed to cancel pending drip rows", err)
  }

  // Resume logged an event and pause did not, so the timeline showed
  // "Sequence resumed" with neither the pause before it nor the one
  // after — a run of events of which half were invisible. Ralph van de
  // Donk read as resumed while his rows sat cancelled six seconds later.
  await supabase.from("prospect_events").insert({
    prospect_id: prospectId,
    event_type: "sequence_paused",
    metadata: {},
  })

  return { success: true }
}

/**
 * PR 5 of the drip pipeline: load the full sequence status for a prospect
 * for the admin Sales view's details panel. Returns the intro send (if any)
 * from company_outreach plus the followup + final rows from email_drip_queue.
 *
 * Returned shape is intentionally flat and UI-friendly — the caller renders
 * each step as a row with timestamp + status badge.
 */
export type ProspectSequenceStep = {
  /** Stable id for the step. Known Arco templates get autocompletion;
   *  Apollo steps use the free-form `apollo-step-<n>` namespace and rely
   *  on the templateDisplayName fallback. */
  template:
    | "prospect-intro"
    | "prospect-followup"
    | "prospect-final"
    | "new-professional-invite"
    | "new-professional-followup"
    | "new-professional-final"
    | (string & {})
  label: string
  /**
   *   sent      — email_drip_queue.sent_at is set (cron sent it)
   *   queued    — pending row: send_at in future, not yet sent/cancelled
   *   paused    — cancelled with reason 'paused'; resume will re-enqueue
   *   finished  — cancelled with reason 'status_change' (prospect converted)
   *               or 'manual' (admin clicked Finish sequence)
   *   cancelled — cancelled for any other reason (bounce, complaint, etc.)
   *   failed    — cron hit the retry cap
   *   missing   — no row in email_drip_queue for this (company, template)
   *               (only expected on rows scraped before migration 134)
   */
  status: "sent" | "queued" | "paused" | "finished" | "cancelled" | "failed" | "missing"
  timestamp: string | null
  cancelledReason: string | null
  attemptCount: number
  lastError: string | null
  /** Resend lifecycle event ('sent' | 'delivered' | 'opened' | 'clicked' | 'bounced' | …)
   *  populated by the Resend webhook. Null until the first event lands. */
  lastEvent: string | null
  openedAt: string | null
  clickedAt: string | null
}

/**
 * Source-specific context for the details popup. Apollo prospects already
 * carry their IDs on the prospect row, and arco prospects use the
 * client-side companyMap, so this lookup is only needed for invite
 * prospects: resolve the project they were tagged on plus the project
 * owner's company (the inviter), so the popup can show a real card
 * instead of just IDs.
 */
export type ProspectInviteContext = {
  project: {
    id: string
    slug: string | null
    title: string | null
    photoUrl: string | null
    projectType: string | null
    location: string | null
  } | null
  inviter: {
    id: string
    name: string | null
    slug: string | null
    logoUrl: string | null
    subtitle: string | null
  } | null
}

export async function getProspectInviteContext(prospectId: string): Promise<{
  success: boolean
  context?: ProspectInviteContext
  error?: string
}> {
  const supabase = createServiceRoleSupabaseClient()
  const { data: prospect } = await supabase
    .from("prospects")
    .select("project_id, source")
    .eq("id", prospectId)
    .maybeSingle()

  if (!prospect) return { success: false, error: "Prospect not found" }
  if (prospect.source !== "invites" || !prospect.project_id) {
    return { success: true, context: { project: null, inviter: null } }
  }

  const { data: project } = await supabase
    .from("projects")
    .select("id, slug, title, location, address_city")
    .eq("id", prospect.project_id)
    .maybeSingle()

  // Primary photo (lowest order_index) — same selection rule the email
  // dispatcher uses, kept consistent so the popup mirrors what gets sent.
  const { data: photoRow } = await supabase
    .from("project_photos")
    .select("url")
    .eq("project_id", prospect.project_id)
    .order("order_index", { ascending: true })
    .limit(1)
    .maybeSingle()

  // Inviter = project owner company (project_professionals.is_project_owner)
  const { data: ownerPP } = await supabase
    .from("project_professionals")
    .select("company_id")
    .eq("project_id", prospect.project_id)
    .eq("is_project_owner", true)
    .maybeSingle()

  const { data: inviterCompany } = ownerPP?.company_id
    ? await supabase
        .from("companies")
        .select("id, name, slug, logo_url, city, primary_service:categories!companies_primary_service_id_fkey(name)")
        .eq("id", ownerPP.company_id)
        .maybeSingle()
    : { data: null }

  const context: ProspectInviteContext = {
    project: project
      ? {
          id: project.id,
          slug: project.slug ?? null,
          title: project.title ?? null,
          photoUrl: photoRow?.url ?? null,
          projectType: null, // not surfaced in popup, kept on type for future use
          location: project.address_city ?? project.location ?? null,
        }
      : null,
    inviter: inviterCompany
      ? {
          id: inviterCompany.id,
          name: inviterCompany.name ?? null,
          slug: inviterCompany.slug ?? null,
          logoUrl: inviterCompany.logo_url ?? null,
          subtitle: [(inviterCompany as any).primary_service?.name, inviterCompany.city]
            .filter(Boolean)
            .join(" · ") || null,
        }
      : null,
  }

  return { success: true, context }
}

/**
 * Build a sequence display for an Apollo-source prospect by reading per-step
 * message state from Apollo's /emailer_messages/search endpoint. This is the
 * authoritative source — Apollo's contact-level endpoint exposes only the
 * contact's *position* in the sequence (which counts the next-scheduled step
 * already), not what's actually been sent.
 *
 * Apollo's API silently ignores per-contact filters on this endpoint, so we
 * filter by campaign and narrow client-side. Cost: 1 contact fetch + 1
 * campaign metadata fetch + 1–2 message search pages per popup open.
 */
async function getApolloSequence(prospect: {
  id: string
  source?: string | null
  apollo_contact_id?: string | null
  apollo_sequence_id?: string | null
  emails_sent?: number | null
  last_email_sent_at?: string | null
  sequence_status?: string | null
}): Promise<{ success: boolean; steps: ProspectSequenceStep[]; locale?: "nl" | "en" }> {
  const apiKey = process.env.APOLLO_API_KEY
  if (!apiKey || !prospect.apollo_contact_id) {
    return { success: true, steps: [] }
  }

  const apollo = (path: string, init?: RequestInit) =>
    fetch(`https://api.apollo.io/api/v1${path}`, {
      ...init,
      headers: { "X-Api-Key": apiKey, "Content-Type": "application/json", ...(init?.headers ?? {}) },
      signal: AbortSignal.timeout(8000),
    })

  // 1. Resolve the active campaign id + sequence status from the contact.
  let campaignId = prospect.apollo_sequence_id ?? null
  let sequenceStatus = prospect.sequence_status ?? "active"
  // current_step_position is Apollo's count of how far the contact has
  // progressed through the sequence. Used below to repair "not_sent"
  // states on steps the contact has actually passed (Apollo can mark
  // earlier steps as skipped when a campaign is edited after enrollment).
  let currentStepPosition = 0
  try {
    const r = await apollo(`/contacts/${prospect.apollo_contact_id}`)
    if (r.ok) {
      const d = await r.json()
      const cs = (d?.contact?.contact_campaign_statuses ?? [])[0]
      if (cs) {
        campaignId = cs.emailer_campaign_id ?? campaignId
        sequenceStatus = cs.status ?? sequenceStatus
        currentStepPosition = (cs.current_step_position as number | undefined) ?? 0
      }
    }
  } catch {
    /* fall through to synced fields */
  }

  if (!campaignId) {
    return { success: true, steps: [] }
  }

  // 2. Campaign name + step total (used for the section label).
  let campaignName: string | null = null
  let campaignNumSteps = 0
  try {
    const r = await apollo(`/emailer_campaigns/${campaignId}`)
    if (r.ok) {
      const d = await r.json()
      campaignName = d?.emailer_campaign?.name ?? null
      campaignNumSteps = d?.emailer_campaign?.num_steps ?? 0
    }
  } catch {
    /* non-fatal — we can derive step total from the messages list below */
  }

  // 3. Pull every message in the campaign (Apollo's per-contact filter is
  // silently ignored here, so we filter client-side). Cap at 500 messages to
  // bound runtime; campaigns much larger than that need a different design.
  const messages: any[] = []
  for (let page = 1; page <= 5; page++) {
    try {
      const r = await apollo(`/emailer_messages/search`, {
        method: "POST",
        body: JSON.stringify({
          q_emailer_campaign_ids: [campaignId],
          page,
          per_page: 100,
        }),
      })
      if (!r.ok) break
      const d = await r.json()
      const batch: any[] = d?.emailer_messages ?? []
      messages.push(...batch)
      const total = d?.pagination?.total_entries ?? messages.length
      if (messages.length >= total || batch.length < 100) break
    } catch {
      break
    }
  }

  const mine = messages
    .filter((m) => m.contact_id === prospect.apollo_contact_id)
    .sort((a, b) => (a.campaign_position ?? 0) - (b.campaign_position ?? 0))

  if (mine.length === 0) {
    // No per-message data found — render a minimal placeholder rather than
    // misleading the admin into thinking the sequence is empty.
    return { success: true, steps: [] }
  }

  // 4. Map Apollo message states → our sequence-step statuses.
  //   completed / sent       → sent
  //   scheduled / pending    → queued
  //   failed                 → failed
  //   not_sent / unscheduled → cancelled (with reason)
  const statusOf = (apolloStatus: string | null | undefined): ProspectSequenceStep["status"] => {
    switch ((apolloStatus ?? "").toLowerCase()) {
      case "completed":
      case "sent":
        return "sent"
      case "scheduled":
      case "pending":
        return "queued"
      case "failed":
      case "bounced":
        return "failed"
      case "not_sent":
      case "unscheduled":
      case "skipped":
        return "cancelled"
      default:
        return "missing"
    }
  }

  // Apollo's `due_at` is the scheduled send time; `completed_at` is the actual
  // send time. Pin whichever applies to the row's status.
  const totalSteps = Math.max(campaignNumSteps, mine[mine.length - 1]?.campaign_position ?? mine.length)

  const steps: ProspectSequenceStep[] = []
  for (let i = 1; i <= totalSteps; i++) {
    const m = mine.find((x) => (x.campaign_position ?? 0) === i)
    const baseLabel = i === 1 && campaignName ? `${campaignName} · Step 1` : `Step ${i}`

    if (!m) {
      // Step exists in the campaign template but not yet scheduled for this
      // contact (typical for unfinished sequences where later steps are only
      // materialised once the prior one fires).
      steps.push({
        template: `apollo-step-${i}`,
        label: baseLabel,
        status: sequenceStatus === "finished" ? "finished" : sequenceStatus === "paused" ? "paused" : "missing",
        timestamp: null,
        cancelledReason: null,
        attemptCount: 0,
        lastError: null,
        lastEvent: null,
        openedAt: null,
        clickedAt: null,
      })
      continue
    }

    // Apollo sometimes reports earlier steps as `not_sent`/`unscheduled`/
    // `skipped` even though the contact has progressed past them — typical
    // failure mode is a campaign edit after enrollment that orphans the
    // original step's message. The contact's `current_step_position` is
    // authoritative for "how far have they actually gone" — if step i is
    // <= currentStepPosition, the contact has passed it, so override the
    // bogus "cancelled" status to "sent" with the closest available
    // timestamp (Apollo's `last_event` or the contact's recorded send time
    // for that position fall back to null with an inferred-flag note).
    const rawStatus = statusOf(m.status)
    const stepStatus: ProspectSequenceStep["status"] =
      rawStatus === "cancelled" && currentStepPosition >= i ? "sent" : rawStatus
    steps.push({
      template: `apollo-step-${i}`,
      label: m.subject ? (i === 1 && campaignName ? `${campaignName} · ${m.subject}` : m.subject) : baseLabel,
      status: stepStatus,
      timestamp: m.completed_at ?? m.due_at ?? null,
      cancelledReason: m.failure_reason ?? m.not_sent_reason ?? null,
      attemptCount: 0,
      lastError: m.failure_reason ?? null,
      lastEvent: null,
      openedAt: null,
      clickedAt: null,
    })
  }

  return { success: true, steps }
}

/** Shape of an email_drip_queue row as fetched by the popup-sequence
 *  loaders. Kept inline rather than imported from supabase types so
 *  type drift in the auto-generated schema doesn't break this view. */
type DripQueueRow = {
  template: string
  send_at: string | null
  sent_at: string | null
  cancelled_at: string | null
  cancelled_reason: string | null
  attempt_count: number | null
  last_error: string | null
  opened_at: string | null
  clicked_at: string | null
  last_event_cached: string | null
}

/** Convert an email_drip_queue row into the popup's ProspectSequenceStep
 *  shape. Used by both the arco / invites branch (followup + final from
 *  the queue) and the apollo branch (intro + followup + final all
 *  queued via auto-enrol). */
function queueRowToProspectStep(
  template: ProspectSequenceStep["template"],
  label: string,
  row: DripQueueRow | undefined,
): ProspectSequenceStep {
  if (!row) {
    return {
      template,
      label,
      status: "missing",
      timestamp: null,
      cancelledReason: null,
      attemptCount: 0,
      lastError: null,
      lastEvent: null,
      openedAt: null,
      clickedAt: null,
    }
  }
  let status: ProspectSequenceStep["status"]
  if (row.sent_at) {
    status = "sent"
  } else if (row.cancelled_at) {
    // Distinguish pause (resumable) from finish (terminal) from other
    // cancellations (bounce, complaint, max_attempts) so the popup can
    // render the right badge.
    const reason = row.cancelled_reason
    if (reason === "paused") status = "paused"
    else if (reason === "status_change" || reason === "manual") status = "finished"
    else status = "cancelled"
  } else if (row.last_error && (row.attempt_count ?? 0) >= 1) {
    status = "failed"
  } else {
    status = "queued"
  }
  return {
    template,
    label,
    status,
    timestamp: row.sent_at ?? row.cancelled_at ?? row.send_at ?? null,
    cancelledReason: row.cancelled_reason ?? null,
    attemptCount: row.attempt_count ?? 0,
    lastError: row.last_error ?? null,
    lastEvent: row.last_event_cached ?? null,
    openedAt: row.opened_at ?? null,
    clickedAt: row.clicked_at ?? null,
  }
}

type TemplateEventSummary = {
  sentAt: string | null
  lastEvent: string | null
  openedAt: string | null
  clickedAt: string | null
}

/** Per-template summary of sent + engagement events for a recipient.
 *  Used to overlay live-fired sends (Apollo intro via dispatcher) onto
 *  the queue-derived sequence — without this, a live intro that bounced
 *  shows as "Not queued" with no bounce indicator.
 *
 *  Schema quirk: the Resend webhook writes engagement rows (delivered /
 *  opened / clicked / bounced / complained) with template=NULL — only
 *  the 'sent' row carries the template. Both sides share the messageId
 *  (sent.provider_event_id = messageId; engagement.metadata.resend_message_id
 *  = messageId), so we resolve template by messageId in JS. lastEvent
 *  picks the most-recent terminal/engagement event, mirroring the cadence
 *  of the queue's last_event_cached. */
/**
 * The mails a contact can be sent while they are being acquired.
 *
 * NAMED ONCE, because the same set was written out three times and the
 * three had drifted apart. A contact promoted to Showcase mid-track
 * carries prospect-* rows instead of outreach-*; the queue query knew
 * that, the events join did not, and the branch gate did not either. So
 * such a contact fell through to the Apollo lookup, which for anyone
 * without an apollo_sequence_id returns nothing — an empty sequence, no
 * mails in the timeline, and no first-send date for the Contacted
 * marker to sit on.
 *
 * SERIES are the ladders whose steps render as named rows, and whose
 * intro can fire LIVE with no queue row behind it — which is why they,
 * and not the stage mails, are what the events join has to cover.
 */
const OUTREACH_SERIES = ["outreach-intro", "outreach-followup", "outreach-final"] as const
const SHOWCASE_SERIES = ["prospect-intro", "prospect-followup", "prospect-final"] as const
const SERIES_TEMPLATES: readonly string[] = [...OUTREACH_SERIES, ...SHOWCASE_SERIES]
/** Stage mails: always queued, one row each, no live path. */
const STAGE_TEMPLATES = ["visitor-nudge", "visitor-nudge-2", "verified-reminder", "owned-welcome", "company-live", "listed-professionals", "listed-backlink"] as const
const CAMPAIGN_TEMPLATES: readonly string[] = [...SERIES_TEMPLATES, ...STAGE_TEMPLATES]

/** De twee Visitor-stappen, in volgorde. Eén plek, omdat de kaart ze op
 *  twee plekken rendert en de tweede stap er bij de eerste uitbreiding
 *  al uit viel. */
const VISITOR_NUDGE_STEPS = [
  ["visitor-nudge", "Visitor Nudge"],
  ["visitor-nudge-2", "Visitor Nudge 2"],
] as const

async function fetchOutreachEventsByTemplate(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  recipientEmail: string,
): Promise<Map<string, TemplateEventSummary>> {
  const { data: events } = await supabase
    .from("email_events")
    .select("template, event_type, occurred_at, provider_event_id, metadata")
    .ilike("recipient_email", recipientEmail)
    .order("occurred_at", { ascending: false })

  type RawEvent = {
    template: string | null
    event_type: string
    occurred_at: string
    provider_event_id: string
    metadata: { resend_message_id?: string } | null
  }
  const rows = (events ?? []) as RawEvent[]

  // First pass: map messageId → template via the 'sent' rows. The
  // outreach-* filter happens here instead of in the SQL so the
  // template-less engagement rows are still in `rows` to be linked.
  const messageIdToTemplate = new Map<string, string>()
  for (const ev of rows) {
    if (
      ev.event_type === "sent"
      && ev.template
      && SERIES_TEMPLATES.includes(ev.template)
    ) {
      messageIdToTemplate.set(ev.provider_event_id, ev.template)
    }
  }

  // Second pass: attribute every event to its template via the messageId.
  const byTemplate = new Map<string, TemplateEventSummary>()
  for (const ev of rows) {
    const messageId =
      ev.event_type === "sent"
        ? ev.provider_event_id
        : (ev.metadata?.resend_message_id ?? null)
    if (!messageId) continue
    const template = messageIdToTemplate.get(messageId)
    if (!template) continue

    const slot = byTemplate.get(template) ?? { sentAt: null, lastEvent: null, openedAt: null, clickedAt: null }
    if (ev.event_type === "sent" && !slot.sentAt) slot.sentAt = ev.occurred_at
    if (ev.event_type === "opened" && !slot.openedAt) slot.openedAt = ev.occurred_at
    if (ev.event_type === "clicked" && !slot.clickedAt) slot.clickedAt = ev.occurred_at
    if (!slot.lastEvent && ev.event_type !== "sent") slot.lastEvent = ev.event_type
    byTemplate.set(template, slot)
  }
  return byTemplate
}

/** Merge an event summary into a queue-derived step. Promotes a "missing"
 *  step to "sent" when email_events show a live send happened, and
 *  carries the lastEvent up so the bounce indicator surfaces on the
 *  right row regardless of whether the send went through the queue. */
function mergeStepWithEvents(
  step: ProspectSequenceStep,
  events: TemplateEventSummary | undefined,
): ProspectSequenceStep {
  if (!events) return step
  const promotedFromMissing = step.status === "missing" && events.sentAt
  return {
    ...step,
    status: promotedFromMissing ? "sent" : step.status,
    timestamp: step.timestamp ?? events.sentAt,
    lastEvent: step.lastEvent ?? events.lastEvent,
    openedAt: step.openedAt ?? events.openedAt,
    clickedAt: step.clickedAt ?? events.clickedAt,
  }
}

/**
 * Elk adres waar deze contactpersoon op luistert, als PostgREST-or.
 *
 * De Listed-serie wordt in de wachtrij gezet op het adres dat het
 * BEDRIJF draagt, en dat is niet altijd dat van de prospect. Bij
 * Spanjers Architect staan company-live en listed-professionals onder
 * bas@, terwijl de prospect linda@ is: een zoekopdracht op één adres
 * liet daardoor noch de mail zien die al verstuurd was, noch die van
 * 10 november die nog klaarstond. De kaart kent de aliassen allang —
 * hij geeft ze aan de thread en aan de transactionele mails — alleen
 * de reeksquery keek er niet naar.
 */
function addressOrFilter(addresses: string[]): string {
  return addresses
    .map((a) => a.trim())
    .filter(Boolean)
    .map((a) => `email.ilike.${a}`)
    .join(",")
}

export async function getProspectSequence(
  prospectId: string,
  /** Primair adres + aliassen. Weggelaten → alleen het adres van de
   *  prospect zelf, zoals voorheen. */
  emails?: string[],
): Promise<{
  success: boolean
  steps?: ProspectSequenceStep[]
  /** Language the sequence went out in (or will go out in) — resolved
   *  with the same priority order sendTransactionalEmail uses, so the
   *  admin popup shows the real locale instead of a TLD-only guess. */
  locale?: "nl" | "en"
  error?: string
}> {
  const supabase = createServiceRoleSupabaseClient()

  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, company_id, email, source, apollo_contact_id, apollo_sequence_id, emails_sent, last_email_sent_at, sequence_status")
    .eq("id", prospectId)
    .maybeSingle()

  if (!prospect) return { success: false, error: "Prospect not found" }

  const addresses = Array.from(
    new Set([prospect.email, ...(emails ?? [])].filter(Boolean).map((e) => String(e).trim().toLowerCase())),
  )

  // Outreach (Apollo source): all three steps live in email_drip_queue
  // (auto-enrol queues the intro alongside followup/final instead of
  // firing live).
  if ((prospect as any).source === "apollo") {
    const { data: outreachQueueRows } = await supabase
      .from("email_drip_queue")
      .select("template, send_at, sent_at, cancelled_at, cancelled_reason, attempt_count, last_error, opened_at, clicked_at, last_event_cached")
      .or(addressOrFilter(addresses))
      // prospect-* included: a showcase promotion mid-track swaps the
      // remaining steps to the showcase drip — those rows must show.
      .in("template", CAMPAIGN_TEMPLATES)
      .order("created_at", { ascending: false })

    // Fetched BEFORE the Apollo question, because the answer to that
    // question is "do we know anything about this contact ourselves".
    const outreachEventsByTemplate = await fetchOutreachEventsByTemplate(supabase, prospect.email)

    // Apollo is the fallback for LEGACY contacts — the ones added before
    // auto-enrol existed, who have no local trace at all. It used to be
    // reached by a narrower test: "no outreach-* queue rows". A contact
    // promoted to Showcase has prospect-* rows and no outreach-* ones,
    // so that test sent a contact we knew plenty about off to Apollo,
    // which answers with nothing whenever apollo_sequence_id is null.
    // The panel then showed no mails at all, and the Contacted marker —
    // which reads the first send out of this list — fell back to
    // last_email_sent_at and drifted forward onto the newest mail,
    // landing AFTER the Visitor stage it is supposed to precede.
    const hasLocalRecord =
      (outreachQueueRows ?? []).length > 0
      || Array.from(outreachEventsByTemplate.values()).some((e) => e.sentAt)
    if (!hasLocalRecord) {
      return getApolloSequence(prospect as any)
    }

    const { resolveRecipientLanguage } = await import("@/lib/email-service")
    const outreachLocale = await resolveRecipientLanguage({
      email: prospect.email,
      companyId: prospect.company_id,
    })

    const outreachByTemplate = new Map<string, NonNullable<typeof outreachQueueRows>[number]>()
    for (const row of outreachQueueRows ?? []) {
      if (!outreachByTemplate.has(row.template)) outreachByTemplate.set(row.template, row)
    }

    // email_events was layered on top of the queue rows above.
    // dispatchOutreachIntro fires the intro live via Resend (no queue
    // row), so the queue map alone misses live-fired sends and their
    // bounce/open/click events. email_events is the single source of
    // truth for outbound mail — joined per template, the bounced
    // engagement label lands on the step that actually got the bounce
    // instead of disappearing.
    // Same rule as the showcase steps below: a step exists when there is
    // a queue row or a recorded send.
    //
    // It used to be unconditional, which was safe only while this branch
    // was gated on having outreach-* rows — everyone who got here was on
    // the Outreach track by definition. Now that a Showcase-only contact
    // reaches it too, three empty Outreach steps would follow them
    // around: not as timeline rows (those need a status and a
    // timestamp), but the Channel pills read the step list whole, so the
    // panel would claim a track the contact was never on.
    const outreachSteps: ProspectSequenceStep[] = []
    for (const [tpl, label] of [
      ["outreach-intro", "Intro"],
      ["outreach-followup", "Follow-up"],
      ["outreach-final", "Final"],
    ] as const) {
      const row = outreachByTemplate.get(tpl)
      const events = outreachEventsByTemplate.get(tpl)
      if (!row && !events?.sentAt) continue
      outreachSteps.push(mergeStepWithEvents(queueRowToProspectStep(tpl, label, row), events))
    }

    // Showcase steps appended for tracks swapped mid-sequence (company
    // promoted to showcase). A step renders when there is a queue row OR
    // a recorded send — pure-outreach contacts still see no phantom
    // showcase steps, because they have neither.
    //
    // THE SEND IS ENOUGH ON ITS OWN. The showcase intro fires live, the
    // same way the outreach intro does, and leaves no queue row behind
    // it. Requiring one hid the first mail these contacts were ever
    // sent — the mail that made them Contacted — while the follow-up
    // and final, which ARE queued, showed up underneath it.
    const showcaseLabels: Array<[string, string]> = [
      ["prospect-intro", "Showcase Intro"],
      ["prospect-followup", "Showcase Follow-up"],
      ["prospect-final", "Showcase Final"],
    ]
    for (const [tpl, label] of showcaseLabels) {
      const row = outreachByTemplate.get(tpl)
      const events = outreachEventsByTemplate.get(tpl)
      if (!row && !events?.sentAt) continue
      outreachSteps.push(mergeStepWithEvents(queueRowToProspectStep(tpl, label, row), events))
    }

    // Visitor-nudge: TWEE abstracte queue-rijen (de copy-variant valt
    // pas bij verzenden) — elk zichtbaar zodra hij bestaat, gepland of
    // verstuurd. Alleen stap 1 tonen loog over wat er klaarstaat: de
    // tweede mail stond wel in de queue, maar niet in de kaart.
    for (const [tpl, label] of VISITOR_NUDGE_STEPS) {
      const row = outreachByTemplate.get(tpl)
      if (row) outreachSteps.push(queueRowToProspectStep(tpl, label, row))
    }
    const verifiedRow = outreachByTemplate.get("verified-reminder")
    if (verifiedRow) outreachSteps.push(queueRowToProspectStep("verified-reminder", "Verified Reminder", verifiedRow))
    const ownedRow = outreachByTemplate.get("owned-welcome")
    if (ownedRow) outreachSteps.push(queueRowToProspectStep("owned-welcome", "Owned Reminder", ownedRow))
    for (const [tpl, label] of [["company-live", "Company Live"], ["listed-professionals", "Listed Professionals"], ["listed-backlink", "Listed Backlink"]] as const) {
      const r = outreachByTemplate.get(tpl)
      if (r) outreachSteps.push(queueRowToProspectStep(tpl, label, r))
    }

    return { success: true, steps: outreachSteps, locale: outreachLocale }
  }

  if (!prospect.company_id) {
    // Arco / invites prospects need a linked company to resolve the queue.
    return { success: true, steps: [] }
  }

  const { resolveRecipientLanguage } = await import("@/lib/email-service")
  const locale = await resolveRecipientLanguage({
    email: prospect.email,
    companyId: prospect.company_id,
  })

  // Pick the template trio for this prospect's source. 'arco' = the original
  // outbound prospect series; 'invites' = the new-professional sequence.
  const isInviteSeries = prospect.source === "invites"
  // Two spellings of one template, deliberately: company_outreach has
  // always stored the intro with underscores, email_drip_queue with
  // dashes. Named apart rather than converted at the call site, where a
  // silent replace() is the kind of thing that works until it doesn't.
  const introTemplateOutreach = isInviteSeries ? "new_professional_invite" : "prospect_intro"
  const introTemplateQueue = isInviteSeries ? "new-professional-invite" : "prospect-intro"
  const followupTemplate = isInviteSeries ? "new-professional-followup" : "prospect-followup"
  const finalTemplate = isInviteSeries ? "new-professional-final" : "prospect-final"

  // SCOPED TO THIS CONTACT, not to the company.
  //
  // Both reads keyed on company_id, which was right while a company
  // could hold exactly one sequence and became wrong the moment each
  // contact held their own (migration 273). A contact added to
  // Wolterinck on 2 October opened with her colleagues' history: a
  // Showcase Intro delivered on 27 September to remco@, a Visitor Nudge
  // opened on 30 September by hwolterinck@, and a Contacted chapter
  // dated five days before she existed — because the chapter is drawn
  // from the earliest sent step, and the earliest step was someone
  // else's.
  //
  // eq() on the address rather than ilike(): every stored address in
  // both tables is already lowercase (verified), and `_` is a LIKE
  // wildcard that is ordinary in an e-mail address. The Apollo branch
  // above still uses ilike — same hazard, older code, left alone here.
  const contactEmail = prospect.email.toLowerCase()

  // Intro: read from company_outreach. Only ever written for intros
  // sent direct via Resend, which is history now — a queued intro row
  // takes precedence below.
  const { data: outreachRows } = await supabase
    .from("company_outreach" as never)
    .select("template, sent_at, opened_at, clicked_at, last_event_cached")
    .eq("email_to", contactEmail)
    .eq("template", introTemplateOutreach)
    .order("sent_at", { ascending: false })
    .limit(1)

  // Every step this contact holds. Most recent row per template wins.
  const { data: queueRows } = await supabase
    .from("email_drip_queue")
    .select("template, send_at, sent_at, cancelled_at, cancelled_reason, attempt_count, last_error, opened_at, clicked_at, last_event_cached")
    .or(addressOrFilter(addresses))
    .in("template", [introTemplateQueue, followupTemplate, finalTemplate, "visitor-nudge", "visitor-nudge-2", "verified-reminder", "owned-welcome", "company-live", "listed-professionals", "listed-backlink"])
    .order("created_at", { ascending: false })

  // Build a map: template → most recent row (we sorted desc above)
  const queueByTemplate = new Map<string, NonNullable<typeof queueRows>[number]>()
  for (const row of queueRows ?? []) {
    if (!queueByTemplate.has(row.template)) {
      queueByTemplate.set(row.template, row)
    }
  }

  const introRow = (outreachRows ?? [])[0] as
    | { template: string; sent_at: string | null; opened_at: string | null; clicked_at: string | null; last_event_cached: string | null }
    | undefined
  const followupRow = queueByTemplate.get(followupTemplate)
  const finalRow = queueByTemplate.get(finalTemplate)


  const introStepTemplate = introTemplateQueue as ProspectSequenceStep["template"]
  const introLabel = isInviteSeries ? "Invite" : "Intro"
  // The intro is a queue row now, like every other step, so it can read
  // as Scheduled before it goes out. Rows from before that change were
  // sent straight through Resend and have no queue row at all — those
  // still come from company_outreach, which is why this falls back
  // rather than simply switching.
  const queuedIntroRow = queueByTemplate.get(introStepTemplate)
  const steps: ProspectSequenceStep[] = [
    queuedIntroRow
      ? queueRowToProspectStep(introStepTemplate, introLabel, queuedIntroRow)
      : {
          template: introStepTemplate,
          label: introLabel,
          status: introRow?.sent_at ? "sent" : "missing",
          timestamp: introRow?.sent_at ?? null,
          cancelledReason: null,
          attemptCount: 0,
          lastError: null,
          lastEvent: introRow?.last_event_cached ?? null,
          openedAt: introRow?.opened_at ?? null,
          clickedAt: introRow?.clicked_at ?? null,
        },
    queueRowToProspectStep(followupTemplate, "Follow-up", followupRow),
    queueRowToProspectStep(finalTemplate, "Final", finalRow),
  ]

  // Visitor-nudge: beide stappen, elk alleen als er een rij voor is —
  // geen spook-"missing" stap.
  for (const [tpl, label] of VISITOR_NUDGE_STEPS) {
    const row = queueByTemplate.get(tpl)
    if (row) steps.push(queueRowToProspectStep(tpl, label, row))
  }
  const verifiedRow = queueByTemplate.get("verified-reminder")
  if (verifiedRow) steps.push(queueRowToProspectStep("verified-reminder", "Verified Reminder", verifiedRow))
  const ownedRow = queueByTemplate.get("owned-welcome")
  if (ownedRow) steps.push(queueRowToProspectStep("owned-welcome", "Owned Reminder", ownedRow))
  for (const [tpl, label] of [["company-live", "Company Live"], ["listed-professionals", "Listed Professionals"], ["listed-backlink", "Listed Backlink"]] as const) {
    const r = queueByTemplate.get(tpl)
    if (r) steps.push(queueRowToProspectStep(tpl, label, r))
  }

  return { success: true, steps, locale }
}

/**
 * Resume a paused prospect sequence.
 *
 * Pause cancelled the pending drip rows with reason 'paused'. Resume
 * re-enqueues fresh rows for each step that hasn't been sent yet, with
 * new send_at timestamps (now + 3 business days for the follow-up,
 * now + 7 for the final). Variables are copied from the last cancelled
 * row so the email renders identically.
 *
 * Steps that were already sent (e.g. sequence was paused AFTER the
 * follow-up fired) are skipped — we don't re-send.
 */
export async function resumeProspectSequence(prospectId: string) {
  const supabase = createServiceRoleSupabaseClient()
  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, company_id, email, sequence_status, source")
    .eq("id", prospectId)
    .single()

  if (!prospect) return { success: false, error: "Prospect not found" }
  if (prospect.sequence_status !== "paused") {
    return { success: false, error: "Sequence is not paused" }
  }

  // ── Has the track changed under the paused sequence? ────────────────
  //
  // A company promoted to Showcase while its contact sat paused belongs
  // in a different sequence than the one that was running. Resume used
  // to re-queue the old track regardless, so an Outreach follow-up went
  // out to a firm whose page we had since built.
  //
  // IT CANNOT SIMPLY CONTINUE ON THE NEW TRACK, and the reason is in the
  // copy. The showcase follow-up opens with "a few days ago I created a
  // company and project page for you — just checking whether you saw
  // it". A contact who only ever got the cold Outreach intro never got
  // that mail: step 2 of this series refers back to a step 1 that, for
  // them, does not exist.
  //
  // So a changed track restarts, intro and all. That is not a duplicate
  // pitch: the showcase intro announces a page that did not exist when
  // this contact was first mailed, and it is the mail the rest of the
  // sequence leans on.
  const effectiveTrack = await resolveEffectiveTrack(supabase, prospect)
  const queuedTrack = await currentQueuedTrack(supabase, prospect)
  if (queuedTrack && queuedTrack !== effectiveTrack) {
    const TRACK_LABEL: Record<SequenceTrack, string> = {
      apollo: "Outreach", arco: "Showcase", invites: "Invite",
    }
    // Restart reads the effective track itself, so it lands on the new
    // one. It expects 'paused' or any other state and sets its own.
    const result = await restartProspectSequence(prospectId)
    if (!result.success) return result
    await supabase.from("prospect_events").insert({
      prospect_id: prospectId,
      event_type: "sequence_track_changed",
      metadata: { from: TRACK_LABEL[queuedTrack], to: TRACK_LABEL[effectiveTrack] },
    })
    return {
      success: true,
      warning: `Company moved to ${TRACK_LABEL[effectiveTrack]} — restarted on that sequence instead of resuming ${TRACK_LABEL[queuedTrack]}.`,
    }
  }

  try {
    const { nextBusinessSlot } = await import("@/lib/date-utils")
    const { claimSequenceSlots } = await import("@/lib/drip-queue")
    // Pick the right template trio + sequence label for this prospect's
    // source. apollo (Outreach) cadence is Day 3 / Day 10 to match the
    // dispatcher; arco + invites stay on Day 3 / Day 7 as before.
    // claimSequenceSlots picks the next free slot on each target day so
    // resume doesn't pile rows at 09:00 sharp alongside the morning's
    // other queued sends — and claims both steps in one call, so a full
    // calendar can delay the pair but never collapse it onto one day.
    let sequenceName: string
    let stepConfig: Array<{ template: string; step: number; sendAt: string }>
    // effectiveTrack, not source — the same answer the switch check
    // above used, so resume cannot queue one track while having decided
    // on another.
    if (effectiveTrack === "invites") {
      sequenceName = "new-professional-invite"
      {
        const [followup, final] = await claimSequenceSlots(supabase, [nextBusinessSlot(3), nextBusinessSlot(7)])
        stepConfig = [
          { template: "new-professional-followup", step: 1, sendAt: followup.toISOString() },
          { template: "new-professional-final", step: 2, sendAt: final.toISOString() },
        ]
      }
    } else if (effectiveTrack === "apollo") {
      sequenceName = "outreach"
      {
        const [followup, final] = await claimSequenceSlots(supabase, [nextBusinessSlot(3), nextBusinessSlot(10)])
        stepConfig = [
          { template: "outreach-followup", step: 1, sendAt: followup.toISOString() },
          { template: "outreach-final", step: 2, sendAt: final.toISOString() },
        ]
      }
    } else {
      sequenceName = "prospect-outreach"
      {
        const [followup, final] = await claimSequenceSlots(supabase, [nextBusinessSlot(3), nextBusinessSlot(7)])
        stepConfig = [
          { template: "prospect-followup", step: 1, sendAt: followup.toISOString() },
          { template: "prospect-final", step: 2, sendAt: final.toISOString() },
        ]
      }
    }

    // Skip pro-audience companies (photographers). Their entry to Arco is
    // via architect credit, not outbound prospect outreach — re-enqueuing
    // a sequence on resume would spam them. Only meaningful when company_id
    // is set; Outreach without a linked company skips this guard.
    // Unsubscribed / Complained / Not Interested / Bounced: hervatten
    // plant niets meer in. De knop staat in de kaart naast een contact
    // dat al nee heeft gezegd, en tot nu toe deed hij gewoon zijn werk.
    {
      const { isSuppressedForBulk } = await import("@/lib/email/opt-out")
      if (await isSuppressedForBulk(prospect.email)) {
        return { success: false, error: "Contact is uitgeschreven of op niet-geïnteresseerd gezet — niets ingepland." }
      }
    }

    let skipResumeDrip = false
    if (prospect.company_id) {
      const { isProAudienceCompany } = await import("@/lib/drip-queue")
      skipResumeDrip = await isProAudienceCompany(supabase, prospect.company_id)
    }

    for (const { template, step, sendAt } of stepConfig) {
      // Most recent row for this (company OR email, template) — carries
      // the variables payload and tells us whether the step already
      // went out. Apollo prospects without a company_id key on email.
      let lastRowQuery = supabase
        .from("email_drip_queue")
        .select("variables, sent_at, email")
        .eq("template", template)
        .order("created_at", { ascending: false })
        .limit(1)
      lastRowQuery = prospect.company_id
        ? lastRowQuery.eq("company_id", prospect.company_id)
        : lastRowQuery.ilike("email", prospect.email)
      const { data: lastRow } = await lastRowQuery.maybeSingle()

      if (lastRow?.sent_at) continue
      if (skipResumeDrip) continue

      // Revive the cancelled row when one exists. The queue's unique
      // index counts cancelled rows, so the fresh insert below 23505s
      // against them and gets skipped as "already enrolled" — the old
      // behaviour queued NOTHING on resume while still flipping the
      // sequence to active (Johan @ silva.builders, Aug 11: paused at
      // 12:37, "resumed" at 12:38, no follow-ups scheduled).
      let cancelledQuery = supabase
        .from("email_drip_queue")
        .select("id")
        .eq("template", template)
        .not("cancelled_at", "is", null)
        .is("sent_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
      cancelledQuery = prospect.company_id
        ? cancelledQuery.eq("company_id", prospect.company_id)
        : cancelledQuery.ilike("email", prospect.email)
      const { data: cancelledRow } = await cancelledQuery.maybeSingle()
      if (cancelledRow?.id) {
        const { error: reviveError } = await supabase
          .from("email_drip_queue")
          .update({ cancelled_at: null, cancelled_reason: null, send_at: sendAt } as never)
          .eq("id", cancelledRow.id)
        if (!reviveError) continue
        console.error("[resumeProspectSequence] Failed to revive cancelled row", template, reviveError)
      }

      const { error: insertError } = await supabase
        .from("email_drip_queue")
        .insert({
          company_id: prospect.company_id ?? null,
          email: lastRow?.email ?? prospect.email,
          template,
          sequence: sequenceName,
          step,
          variables: (lastRow?.variables as Record<string, unknown> | null) ?? {},
          send_at: sendAt,
        } as never)

      if (insertError && (insertError as { code?: string }).code !== "23505") {
        console.error("[resumeProspectSequence] Failed to re-enqueue", template, insertError)
      }
    }
  } catch (err) {
    console.error("[resumeProspectSequence] Re-enqueue loop threw", err)
  }

  await supabase.from("prospects").update({ sequence_status: "active" }).eq("id", prospectId)
  await supabase.from("prospect_events").insert({
    prospect_id: prospectId,
    event_type: "sequence_resumed",
    metadata: {},
  })
  return { success: true }
}

/**
 * Finish a prospect sequence manually — admin clicked "Finish sequence"
 * in the dropdown. Cancels any pending drip rows (reason: manual) and
 * flips the prospect row to sequence_status 'finished'. Does not reopen
 * — restart the sequence if you need a new cadence.
 */
export async function finishProspectSequence(prospectId: string) {
  const supabase = createServiceRoleSupabaseClient()
  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, email, company_id, sequence_status")
    .eq("id", prospectId)
    .single()

  if (!prospect) return { success: false, error: "Prospect not found" }
  if (prospect.sequence_status === "finished") {
    return { success: false, error: "Sequence is already finished" }
  }

  // Cancel by both selectors so Apollo/Outreach prospects without a
  // company_id still get their pending drips finished.
  try {
    const { cancelPendingDripRows } = await import("@/lib/drip-queue")
    await cancelPendingDripRows(supabase, {
      companyId: prospect.company_id ?? undefined,
      email: prospect.email,
      reason: "manual",
    })
  } catch (err) {
    console.error("[finishProspectSequence] Failed to cancel pending drip rows", err)
  }

  await supabase.from("prospects").update({ sequence_status: "finished" }).eq("id", prospectId)
  await supabase.from("prospect_events").insert({
    prospect_id: prospectId,
    event_type: "sequence_finished",
    metadata: { trigger: "admin_manual" },
  })
  return { success: true }
}

/**
 * Restart a finished sequence. Branches on source the same way
 * startProspectSequence does:
 *   - 'invites' → re-fire the new-professional invite via the dispatcher
 *     using the prospect's stored project_id (intro now via Resend,
 *     followup + final back into the drip queue).
 *   - 'arco'    → re-send prospect-intro and re-enqueue followup + final.
 */
/** De drie verkoopreeksen. Stage-mails (visitor-nudge, owned-welcome,
 *  company-live) vallen er bewust buiten: die mogen gewoon klaarstaan
 *  terwijl je een reeks start of herstart. */
const SEQUENCE_TEMPLATE_FILTER =
  "template.like.outreach-%,template.like.prospect-%,template.like.new-professional-%"

/** Staat er al een verkoopreeks klaar voor dit adres? */
async function pendingSequenceMail(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  email: string,
): Promise<{ template: string; send_at: string } | null> {
  const { data } = await supabase
    .from("email_drip_queue")
    .select("template, send_at")
    .ilike("email", email)
    .is("sent_at", null)
    .is("cancelled_at", null)
    .or(SEQUENCE_TEMPLATE_FILTER)
    .order("send_at", { ascending: true })
    .limit(1)
    .maybeSingle()
  return (data as { template: string; send_at: string } | null) ?? null
}

/**
 * Een herstart vervangt, hij stapelt niet.
 *
 * Marion Alders kreeg op 5 november twee volledige sets van drie mails
 * omdat er negen seconden tussen twee klikken zat: de knop is tijdens
 * de aanroep uitgeschakeld, maar de eerste was allang klaar — en had
 * stil niets opgeleverd, dus een tweede klik was een redelijke reactie.
 *
 * De partiële unique-index op (lower(email), template) WHERE pending
 * had dat moeten vangen, maar de eerste set stond toen al op
 * cancelled: niet pending, dus geen conflict. Dat gat gaat hier dicht
 * aan de voorkant, door de vorige reeks met zoveel woorden in te
 * trekken voordat de nieuwe wordt ingepland.
 */
async function retirePendingSequence(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  email: string,
): Promise<number> {
  const { data } = await supabase
    .from("email_drip_queue")
    .update({ cancelled_at: new Date().toISOString(), cancelled_reason: "restarted" })
    .ilike("email", email)
    .is("sent_at", null)
    .is("cancelled_at", null)
    .or(SEQUENCE_TEMPLATE_FILTER)
    .select("id")
  return ((data ?? []) as unknown[]).length
}

/**
 * Een handmatige Start of Restart overstemt de statuspoort.
 *
 * Migratie 274 hangt een trigger op email_drip_queue die een rij METEEN
 * annuleert als het contact op 'visitor' staat, of als zijn
 * sequence_status 'finished' of 'paused' is. Voor een automatische mail
 * klopt dat: die hoort iemand niet in te halen die al verder is. Voor
 * een mens die op Restart drukt klopt het niet — Marion Alders kreeg op
 * 5 november twee keer drie rijen die op dezelfde microseconde werden
 * aangemaakt en geannuleerd, en de knop meldde gewoon succes.
 *
 * In plaats van de trigger te verzwakken draaien we hier terug wat hij
 * zojuist deed, en alleen dat: rijen uit DEZE aanroep, geannuleerd op
 * het moment van aanmaken, nog niet verstuurd, met een verzendmoment in
 * de toekomst. Dat is dezelfde vingerafdruk — cancelled_at =
 * created_at — die migratie 274 zelf gebruikte om een lichting te
 * repareren. Annuleringen die daarna komen (een bounce, een reply, de
 * stagepoort in de cron) blijven gewoon staan.
 *
 * Levert ook het antwoord op dat de knop tot nu toe niet gaf: hoeveel
 * er echt klaarstaat, en zo niet, waarom niet.
 */
async function releaseManualEnqueue(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  email: string,
  since: string,
): Promise<{ queued: number; revived: number }> {
  const { data } = await supabase
    .from("email_drip_queue")
    .select("id, created_at, cancelled_at, sent_at, send_at")
    .ilike("email", email)
    .gte("created_at", since)
  const rows = (data ?? []) as Array<{
    id: string; created_at: string; cancelled_at: string | null
    sent_at: string | null; send_at: string
  }>
  const now = Date.now()
  const birthCancelled = rows.filter((r) =>
    r.sent_at === null
    && r.cancelled_at !== null
    && r.cancelled_at === r.created_at
    && new Date(r.send_at).getTime() > now)
  if (birthCancelled.length > 0) {
    await supabase
      .from("email_drip_queue")
      .update({ cancelled_at: null, cancelled_reason: null })
      .in("id", birthCancelled.map((r) => r.id))
  }
  const queued = rows.filter((r) =>
    r.sent_at === null
    && (r.cancelled_at === null || birthCancelled.some((b) => b.id === r.id))).length
  return { queued, revived: birthCancelled.length }
}

/** Waarom er niets kon worden ingepland. Deze vier blokkeren het
 *  verzenden vóór de wachtrij, dus er ontstaat geen rij om te
 *  annuleren — en zonder uitleg leest dat als "er gebeurde niets". */
function enqueueBlockedReason(p: {
  bounced_at?: string | null; complained_at?: string | null
  unsubscribed_at?: string | null; not_interested_at?: string | null
}): string | null {
  if (p.complained_at) return "This address marked us as spam — nothing can be sent to it."
  if (p.bounced_at) return "This address bounced earlier. Nothing will be sent until a different address is on the contact."
  if (p.unsubscribed_at) return "This contact unsubscribed."
  if (p.not_interested_at) return "This contact is marked not interested."
  return null
}

export async function restartProspectSequence(prospectId: string) {
  const supabase = createServiceRoleSupabaseClient()
  const { data: prospect } = await supabase
    .from("prospects")
    .select("id, email, company_id, company_name, contact_name, source, emails_sent, emails_delivered, sequence_status, project_id, bounced_at, complained_at, unsubscribed_at, not_interested_at")
    .eq("id", prospectId)
    .single()

  if (!prospect) return { success: false, error: "Prospect not found" }

  const blocked = enqueueBlockedReason(prospect as never)
  if (blocked) return { success: false, error: blocked }

  // Eerst de vorige reeks intrekken, dan pas de nieuwe inplannen —
  // anders levert twee keer klikken twee volledige sets op.
  await retirePendingSequence(supabase, prospect.email)

  // Vanaf hier tellen we alleen rijen die DEZE aanroep aanmaakt.
  const enqueuedSince = new Date().toISOString()
  const previousStatus = prospect.sequence_status ?? "not_started"
  await supabase.from("prospects").update({ sequence_status: "active" }).eq("id", prospectId)

  // Same exception-safety as startProspectSequence — see note there.
  try {

  // The EFFECTIVE track, so a restart after a showcase upgrade re-fires
  // the showcase story rather than the cold one the contact started on.
  const track = await resolveEffectiveTrack(supabase, prospect)

  // ── Invite-source restart: dispatcher with project context ──
  if (track === "invites") {
    if (!prospect.company_id) {
      await supabase.from("prospects").update({ sequence_status: previousStatus }).eq("id", prospectId)
      return { success: false, error: "No linked company" }
    }
    if (!prospect.project_id) {
      await supabase.from("prospects").update({ sequence_status: previousStatus }).eq("id", prospectId)
      return { success: false, error: "Invite prospect has no linked project" }
    }
    const { dispatchProfessionalInvite } = await import("@/lib/invites/dispatch-professional-invite")
    const result = await dispatchProfessionalInvite(supabase, {
      recipientEmail: prospect.email,
      projectId: prospect.project_id,
      inviterName: "Project owner",
      recipientCompanyId: prospect.company_id,
    })
    if (!result.success) {
      await supabase.from("prospects").update({ sequence_status: previousStatus }).eq("id", prospectId)
      return { success: false, error: result.reason ?? "Failed to send invite email" }
    }
    await supabase.from("prospect_events").insert({
      prospect_id: prospectId,
      event_type: "email_resent",
      metadata: { template: "new_professional_invite", email: prospect.email },
    })
    const inv = await releaseManualEnqueue(supabase, prospect.email, enqueuedSince)
    if (inv.queued === 0) {
      return { success: false, error: "The invite was accepted but nothing stayed in the queue — check the contact's status." }
    }
    return { success: true, warning: inv.revived > 0 ? `${inv.revived} mail(s) were auto-cancelled on insert and have been restored.` : undefined }
  }

  // ── Apollo-source restart: re-fire the Outreach intro + drip ──
  if (track === "apollo") {
    // Dezelfde poort als in de cron, zodat een knop op /admin/sales de
    // pauze niet per ongeluk opheft. Alleen de KOUDE baan: showcase
    // valt hierboven in de arco-tak en start gewoon door.
    const { COLD_OUTREACH_PAUSED, COLD_OUTREACH_PAUSE_REASON } = await import("@/lib/outreach/cold-pause")
    if (COLD_OUTREACH_PAUSED) {
      await supabase.from("prospects").update({ sequence_status: "not_started" }).eq("id", prospectId)
      return { success: false, error: COLD_OUTREACH_PAUSE_REASON }
    }
    const { dispatchOutreachIntro } = await import("@/lib/outreach/dispatch-outreach-intro")
    const firstName =
      (prospect.contact_name as string | null)?.trim().split(/\s+/)[0]
      || prospect.email.split("@")[0]
    const companyName = (prospect.company_name as string | null)?.trim() || prospect.email.split("@")[1] || "your firm"
    const result = await dispatchOutreachIntro(supabase, {
      email: prospect.email,
      firstName,
      companyName,
      companyId: prospect.company_id,
    })
    if (!result.success) {
      await supabase.from("prospects").update({ sequence_status: previousStatus }).eq("id", prospectId)
      return { success: false, error: result.error }
    }
    // Sequence state only — the counters and the contact date follow the
    // real send, in process-drip-queue, now that the intro is queued.
    await supabase.from("prospects").update({ sequence_status: "active" }).eq("id", prospectId)
    await supabase.from("prospect_events").insert({
      prospect_id: prospectId,
      event_type: "sequence_restarted",
      metadata: { track: "outreach", email: prospect.email },
    })
    const out = await releaseManualEnqueue(supabase, prospect.email, enqueuedSince)
    if (out.queued === 0) {
      return { success: false, error: "Nothing stayed in the queue — check the contact's status." }
    }
    return {
      success: true,
      warning: out.revived > 0
        ? `${out.revived} mail(s) were auto-cancelled on insert and have been restored.`
        : result.warning,
    }
  }

  // ── Arco-source restart ──
  if (!prospect.company_id) {
    await supabase.from("prospects").update({ sequence_status: previousStatus }).eq("id", prospectId)
    return { success: false, error: "No linked company" }
  }
  const { sendProspectEmailAction } = await import("@/app/admin/companies/actions")
  const result = await sendProspectEmailAction({
    companyId: prospect.company_id,
    emailTo: prospect.email,
  })

  if (!result.success) {
    await supabase.from("prospects").update({ sequence_status: previousStatus }).eq("id", prospectId)
    return { success: false, error: result.error }
  }

  await supabase.from("prospects").update({ sequence_status: "active" }).eq("id", prospectId)

  await supabase.from("prospect_events").insert({
    prospect_id: prospectId,
    event_type: "sequence_restarted",
    metadata: { track: "showcase", email: prospect.email },
  })

  const sc = await releaseManualEnqueue(supabase, prospect.email, enqueuedSince)
  if (sc.queued === 0) {
    return { success: false, error: "Nothing stayed in the queue — check the contact's status." }
  }
  return {
    success: true,
    warning: sc.revived > 0
      ? `${sc.revived} mail(s) were auto-cancelled on insert and have been restored.`
      : result.warning,
  }
  } catch (err) {
    await supabase.from("prospects").update({ sequence_status: previousStatus }).eq("id", prospectId)
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Sync email open/click stats from Resend API to prospects table.
 * Called in the background when the Sales page loads to backfill
 * webhook gaps. Throttled to run at most once per hour — the Resend
 * webhook handles real-time updates, this is just a safety net.
 */
export async function syncResendEmailStats() {
  if (!process.env.RESEND_API_KEY) return { synced: 0 }

  // Throttle: only sync if last sync was more than 1 hour ago
  try {
    const supabaseCheck = createServiceRoleSupabaseClient()
    const { data: lastSync } = await supabaseCheck
      .from("email_stats_cache" as any)
      .select("cached_at")
      .eq("template_id", "_prospect_sync")
      .maybeSingle()

    if (lastSync?.cached_at) {
      const elapsed = Date.now() - new Date(lastSync.cached_at).getTime()
      if (elapsed < 60 * 60 * 1000) return { synced: 0 }
    }
  } catch { /* non-fatal — proceed with sync */ }

  try {
    const resend = new Resend(process.env.RESEND_API_KEY)

    // Paginate through Resend emails (up to 500) to avoid missing
    // follow-up/final emails that fall beyond the default 20-row page.
    const allEmails: any[] = []
    let after: string | undefined
    for (let page = 0; page < 5; page++) {
      const opts: { limit: number; after?: string } = { limit: 100 }
      if (after) opts.after = after
      const { data, error } = await resend.emails.list(opts)
      if (error || !data) break
      const rows = (data as any)?.data ?? []
      if (rows.length === 0) break
      allEmails.push(...rows)
      if (!(data as any)?.has_more) break
      const lastId = rows[rows.length - 1]?.id
      if (!lastId) break
      after = lastId
    }

    if (allEmails.length === 0) return { synced: 0 }

    const supabaseEvents = createServiceRoleSupabaseClient()

    // Resend's `last_event` counts machine opens (scanner/MPP pixel
    // prefetch < 60s after send) as "opened". Cross-check email_events:
    // a message only counts as opened when it has at least one open
    // that isn't flagged machine and didn't fire within the 60s window.
    const openedMsgIds = allEmails
      .filter((e) => (e.last_event ?? "") === "opened" && e.id)
      .map((e) => e.id as string)
    const realOpenMsgs = new Set<string>()
    if (openedMsgIds.length > 0) {
      const sentAtByMsg = new Map<string, string>()
      for (const e of allEmails) {
        if (e.id && e.created_at) sentAtByMsg.set(e.id as string, e.created_at as string)
      }
      const sentRows = await fetchAllPagesChunked<{ provider_event_id: string; occurred_at: string }>(
        openedMsgIds,
        (chunk) => (from, to) =>
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (supabaseEvents as any)
            .from("email_events")
            .select("provider_event_id, occurred_at")
            .eq("event_type", "sent")
            .in("provider_event_id", chunk)
            .range(from, to),
      )
      for (const r of sentRows) sentAtByMsg.set(r.provider_event_id, r.occurred_at)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const openRows = await fetchAllPagesChunked<{ metadata: any; occurred_at: string }>(
        openedMsgIds,
        (chunk) => (from, to) =>
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (supabaseEvents as any)
            .from("email_events")
            .select("metadata, occurred_at")
            .eq("event_type", "opened")
            .in("metadata->>resend_message_id", chunk)
            .range(from, to),
      )
      for (const r of openRows) {
        const msgId = r.metadata?.resend_message_id as string | undefined
        if (!msgId || r.metadata?.machine === true) continue
        const sentAt = sentAtByMsg.get(msgId)
        if (sentAt) {
          const delta = new Date(r.occurred_at).getTime() - new Date(sentAt).getTime()
          if (delta >= 0 && delta < 60_000) continue
        }
        realOpenMsgs.add(msgId)
      }
    }

    // Count per recipient: how many emails were sent, delivered, opened, clicked
    const recipientStats = new Map<string, { sent: number; delivered: number; opened: number; clicked: number }>()
    for (const email of allEmails) {
      let event = email.last_event ?? "sent"
      if (event === "opened" && !realOpenMsgs.has(email.id as string)) event = "delivered"
      const recipients: string[] = Array.isArray(email.to) ? email.to : [email.to]
      for (const to of recipients) {
        if (!to) continue
        const addr = to.toLowerCase().trim()
        const existing = recipientStats.get(addr) ?? { sent: 0, delivered: 0, opened: 0, clicked: 0 }
        existing.sent++
        if (event === "delivered" || event === "opened" || event === "clicked") existing.delivered++
        if (event === "opened" || event === "clicked") existing.opened++
        if (event === "clicked") existing.clicked++
        recipientStats.set(addr, existing)
      }
    }

    const supabase = createServiceRoleSupabaseClient()
    let synced = 0

    const recipientAddresses = Array.from(recipientStats.keys())
    if (recipientAddresses.length === 0) return { synced: 0 }

    const { data: prospects } = await supabase
      .from("prospects")
      .select("id, email, emails_sent, emails_delivered, emails_opened, emails_clicked")
      .in("email", recipientAddresses)

    for (const prospect of prospects ?? []) {
      const stats = recipientStats.get(prospect.email.toLowerCase().trim())
      if (!stats) continue

      const updates: Record<string, unknown> = {}
      if (stats.sent > (prospect.emails_sent ?? 0)) updates.emails_sent = stats.sent
      if (stats.delivered > (prospect.emails_delivered ?? 0)) updates.emails_delivered = stats.delivered
      if (stats.opened > (prospect.emails_opened ?? 0)) updates.emails_opened = stats.opened
      if (stats.clicked > (prospect.emails_clicked ?? 0)) updates.emails_clicked = stats.clicked

      if (Object.keys(updates).length > 0) {
        await supabase.from("prospects").update(updates).eq("id", prospect.id)
        synced++
      }
    }

    // ── Drip queue backfill ──
    // Followup / final rows sent before migration 144 + the cron update
    // landed have NULL resend_message_id, so the Resend webhook can't fan
    // open / click events back to them. Match by the `template` tag we
    // attach to every send + recipient + nearest sent_at, then patch the
    // row with the message id and the engagement state Resend reports.
    const { data: unmatchedDrips } = await supabase
      .from("email_drip_queue")
      .select("id, template, email, sent_at")
      .is("resend_message_id", null)
      .not("sent_at", "is", null)

    type DripCandidate = { id: string; sent_at: string }
    const dripsByKey = new Map<string, DripCandidate[]>()
    for (const row of unmatchedDrips ?? []) {
      if (!row.email || !row.template || !row.sent_at) continue
      const key = `${row.template}::${row.email.toLowerCase().trim()}`
      const list = dripsByKey.get(key) ?? []
      list.push({ id: row.id as string, sent_at: row.sent_at as string })
      dripsByKey.set(key, list)
    }

    let dripPatched = 0
    if (dripsByKey.size > 0) {
      for (const email of allEmails) {
        const tags = (email as any).tags
        const templateTag = Array.isArray(tags)
          ? tags.find((t: { name?: string }) => t?.name === "template")?.value
          : undefined
        if (!templateTag) continue
        const recipients: string[] = Array.isArray(email.to) ? email.to : [email.to]
        for (const to of recipients) {
          if (!to) continue
          const key = `${templateTag}::${to.toLowerCase().trim()}`
          const candidates = dripsByKey.get(key)
          if (!candidates || candidates.length === 0) continue
          // Pick the row whose sent_at is closest to Resend's created_at —
          // protects against a re-enqueue having multiple rows for the
          // same (template, recipient) pair.
          const resendTs = new Date(email.created_at).getTime()
          let best = candidates[0]
          let bestDelta = Math.abs(new Date(best.sent_at).getTime() - resendTs)
          for (const c of candidates.slice(1)) {
            const delta = Math.abs(new Date(c.sent_at).getTime() - resendTs)
            if (delta < bestDelta) { best = c; bestDelta = delta }
          }
          const lastEvent = (email as any).last_event ?? "sent"
          const update: Record<string, unknown> = {
            resend_message_id: email.id,
            last_event_cached: lastEvent,
            last_event_cached_at: new Date().toISOString(),
          }
          // Stamp opened_at / clicked_at when Resend reports them — engagement
          // function uses both lastEvent and the timestamp columns. Resend's
          // list response only carries created_at, so we approximate the
          // engagement timestamp with that (good enough for the popup which
          // only checks for non-null).
          if (lastEvent === "opened" || lastEvent === "clicked") {
            update.opened_at = email.created_at
          }
          if (lastEvent === "clicked") {
            update.clicked_at = email.created_at
          }
          await supabase.from("email_drip_queue").update(update as never).eq("id", best.id)
          dripPatched++
          dripsByKey.set(key, candidates.filter((c) => c.id !== best.id))
        }
      }
    }

    // Record sync timestamp so we don't re-sync within the hour
    await supabase
      .from("email_stats_cache" as any)
      .upsert({ template_id: "_prospect_sync", cached_at: new Date().toISOString(), sends: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0 }, { onConflict: "template_id" })

    return { synced, dripPatched }
  } catch {
    return { synced: 0 }
  }
}

/**
 * Promote a catalogued outreach company to Showcase — in drie stappen,
 * zodat er nooit een lege showcasepagina live staat:
 *
 *   1. Nu: source wordt 'manual' (kanaal Showcase via regel 3b van
 *      showcase-evidence: added + manual), lopende outreach pauzeert, en
 *      de projecten van de site worden op de achtergrond geïnventariseerd
 *      (lib/company-projects). De status blijft 'added': onzichtbaar, maar
 *      wel in /admin/companies, waar je de gevonden projecten kiest.
 *   2. Een admin zet het eerste project live: syncCompanyListedStatus
 *      maakt het bedrijf 'prospected' (Showcased, zichtbaar).
 *   3. Op dat moment gaan de gepauzeerde contacten terug naar 'not
 *      started' en neemt de dagelijkse release ze mee met het
 *      showcaseverhaal (zelfde limiet en bouncebewaking).
 *
 * Claimed companies manage their own visibility and are never touched.
 */
export async function promoteCompanyToShowcase(companyId: string): Promise<{ success: boolean; inventory?: "started" | "running" | "no_website"; error?: string }> {
  // Een "use server"-export is publiek aanroepbaar: alleen admins.
  const { createServerActionSupabaseClient } = await import("@/lib/supabase/server")
  const { isAdminUser } = await import("@/lib/auth-utils")
  const auth = await createServerActionSupabaseClient()
  const { data: { user } } = await auth.auth.getUser()
  if (!user) return { success: false, error: "You must be signed in." }
  const { data: profile } = await auth.from("profiles").select("user_types, admin_role").eq("id", user.id).maybeSingle()
  if (!isAdminUser(profile?.user_types, profile?.admin_role)) return { success: false, error: "Admin access required." }

  const supabase = createServiceRoleSupabaseClient()
  const { data: company } = await supabase
    .from("companies")
    .select("id, status, owner_id, slug, source, domain, website")
    .eq("id", companyId)
    .maybeSingle()
  if (!company) return { success: false, error: "Company not found." }
  if (company.owner_id) return { success: false, error: "Company is already claimed — it manages its own visibility." }
  if (company.status === "prospected" || company.status === "listed") return { success: true }

  // 'manual' maakt het een showcase in voorbereiding: kanaal Showcase en
  // zichtbaar in /admin/companies. Apollo-herkomst blijft in
  // apollo_account_id; de constraint companies_apollo_not_showcased
  // houdt bulkrecords tegen, dit is een bewuste keuze per bedrijf.
  if (company.source !== "manual") {
    const { error } = await supabase
      .from("companies")
      .update({ source: "manual" } as never)
      .eq("id", companyId)
      .is("owner_id", null)
    if (error) return { success: false, error: error.message }
  }

  // Pause any unfinished outreach sequence: the pitch changes once the
  // company is showcased ("your work is featured — claim it"), so queued
  // generic drip emails must not keep sending. The sequence restarts on
  // its own once the first project goes live (syncCompanyListedStatus).
  await supabase
    .from("email_drip_queue")
    .update({ cancelled_at: new Date().toISOString(), cancelled_reason: "promoted_to_showcase" } as never)
    .eq("company_id", companyId)
    .is("sent_at", null)
    .is("cancelled_at", null)
  await supabase
    .from("prospects")
    .update({ sequence_status: "paused" } as never)
    .eq("company_id", companyId)
    .eq("sequence_status", "active")

  // Projecten inventariseren (migratie 380), tenzij er al een loopt.
  let inventory: "started" | "running" | "no_website" = "no_website"
  if (company.domain || company.website) {
    const sb = supabase as any
    const { data: active } = await sb.from("company_project_jobs").select("id").eq("company_id", companyId).eq("kind", "inventory").not("stage", "in", "(done,error)").limit(1)
    if (active?.length) inventory = "running"
    else {
      const { error } = await sb.from("company_project_jobs").insert({ company_id: companyId, kind: "inventory", stage: "queued", requested_by: user.id, state: { trigger: "showcase" } })
      if (error) logger.error("Showcase inventory start failed", { companyId }, error as any)
      else inventory = "started"
    }
  }

  logger.info("Company promoted to showcase (preparing)", { scope: "admin-sales", companyId, inventory })
  return { success: true, inventory }
}

/**
 * Manual Apollo sync — the status pill in the Sales header triggers the
 * same composition the sync-apollo-activity cron runs: per-prospect
 * activity aggregates, then (best-effort) per-message email events and
 * the last_email_sent_at recompute. Logged into apollo_sync_runs with
 * triggered_by 'manual' so the popup history shows it like a cron run.
 */
export async function syncApolloNow(): Promise<{ success: boolean; error?: string; updated: number }> {
  const supabase = createServiceRoleSupabaseClient()
  const { data: runRow } = await supabase
    .from("apollo_sync_runs")
    .insert({
      kind: "activity",
      triggered_by: "manual",
      started_at: new Date().toISOString(),
    } as any)
    .select("id")
    .single()
  const runId = (runRow as any)?.id as string | undefined

  try {
    const { syncApolloActivity, syncApolloEmailEvents, recomputeProspectLastEmailSentAt } = await import("@/lib/apollo-sync")
    const result = await syncApolloActivity()
    try { await syncApolloEmailEvents() } catch { /* best-effort, like the cron */ }
    try { await recomputeProspectLastEmailSentAt() } catch { /* best-effort */ }

    if (runId) {
      await supabase
        .from("apollo_sync_runs")
        .update({
          finished_at: new Date().toISOString(),
          synced_count: result.updated,
          total_count: result.total,
          error_count: result.errorCount,
          last_error: result.lastError,
        } as any)
        .eq("id", runId)
    }
    if (result.lastError && result.updated === 0) {
      return { success: false, error: result.lastError, updated: 0 }
    }
    return { success: true, updated: result.updated }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed"
    if (runId) {
      await supabase
        .from("apollo_sync_runs")
        .update({ finished_at: new Date().toISOString(), error_count: 1, last_error: message } as any)
        .eq("id", runId)
    }
    return { success: false, error: message, updated: 0 }
  }
}
