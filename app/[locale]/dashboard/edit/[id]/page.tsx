"use client"

import { LogoFill } from "@/components/brand/brand-logo"
import { spaceLabelSingular } from "@/lib/type-labels"
import type React from "react"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import {
  ChevronLeft,
  ChevronRight,
  Grid3x3,
  ImageIcon,
  Users,
  FileText,
  MapPin,
  Trash2,
  Plus,
  MoreHorizontal,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Menu,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { useEditor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import Underline from "@tiptap/extension-underline"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { resolveProfessionalServiceIcon } from "@/lib/icons/professional-services"
import { ServicePills } from "@/components/service-pills"
import { CompanyLookup } from "@/components/company-lookup"
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent as ConfirmationDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { ListingStatusModal } from "@/components/listing-status-modal"
import { RejectedNoticeModal } from "@/components/project/rejected-notice-modal"
import {
  type ProjectStatus,
  PROJECT_STATUS_LABELS,
  PROJECT_STATUS_DOT_CLASS,
} from "@/lib/project-status-config"
import {
  type ContributorStatus,
  CONTRIBUTOR_STATUS_LABELS,
  CONTRIBUTOR_STATUS_DOT_CLASS,
  buildOwnerStatusOptions,
} from "@/lib/contributor-status-config"
import { setProjectSectorAction, setProjectStatusAction } from "@/app/admin/projects/actions"
import { venueLabel } from "@/lib/sector"
import { useLocale, useTranslations } from "next-intl"
import { regenerateDescription, saveProjectTranslatedField } from "@/app/new-project/import/actions"
import {
  getProjectTranslation,
  translateBuildingType,
  translateBuildingTypeInput,
  translateCategoryName,
  translateProfessionalService,
  translateProjectStyle,
  translateScopeInput,
} from "@/lib/project-translations"
import { syncCompanyListedStatus } from "@/app/admin/projects/actions"
import { Header } from "@/components/header"
import { EditSubNav } from "@/components/project/edit-sub-nav"
import { CompanyEditTour, type TourStep } from "@/components/company-edit/company-edit-tour"
import { markTourSeen, getTourSeen } from "@/lib/tours/actions"
import { Footer } from "@/components/footer"
import { ProjectBasicsFields } from "@/components/project-details/project-basics-fields"
import { ProjectNarrativeFields } from "@/components/project-details/project-narrative-fields"
import { ProfessionalServiceCard } from "@/components/project-professional-service-card"
import { FeaturePhotoSelectorModal } from "@/components/feature-photo-selector-modal"
import {
  generateYearErrorMessages,
  getPlainTextFromHtml,
  getWordCountFromHtml,
  MAX_TITLE_LENGTH,
  MIN_DESCRIPTION_LENGTH,
  type ProjectDetailsDescriptionCommand,
  type ProjectDetailsFormState,
  type ProjectDetailsSelectField,
  type ProjectDetailsTextField,
  resolveProjectDetailsIcon,
  sortByOrderThenLabel,
} from "@/lib/project-details"
import { PHOTOGRAPHER_SERVICE_SLUG } from "@/lib/photographer-specialties"
import { getBrowserSupabaseClient } from "@/lib/supabase/browser"
import { focusFromClick, focusPosition } from "@/lib/images/focus"
import type { Enums, Tables, TablesUpdate } from "@/lib/supabase/types"
import { useProjectTaxonomyOptions } from "@/hooks/use-project-taxonomy-options"
import {
  ADDITIONAL_FEATURE_ID,
  BUILDING_FEATURE_ID,
  MIN_PHOTOS_REQUIRED,
  OVERLAY_CLASSES,
  useProjectPhotoTour,
  type FeatureOption,
  type UploadedPhoto,
} from "@/hooks/use-project-photo-tour"
import { resolveFeatureIcon } from "@/lib/icons/project-features"
import { handlePlainTextPaste, handlePlainTextDrop } from "@/lib/plain-text-paste"
import { SUBTYPE_ICON_MAP } from "@/components/filter-icon-map"
import { useCompanyEntitlements } from "@/hooks/use-company-entitlements"
import {
  createInvite,
  type ProfessionalOption,
  type InviteData,
} from "@/lib/new-project/invite-professionals"
import {
  findProfessionalByEmailAction,
  getUserEmailAction,
  getAvailableProfessionalsAction
} from "@/app/new-project/actions"
import { createUnlistedCompanyAction, confirmLinkExistingCompanyAction, sendInviteEmailAction, getCompanyOwnerEmailAction } from "@/app/dashboard/edit/actions"
import { enrichCompanyAction } from "@/app/dashboard/edit/enrich-company-actions"
import { PhotographerSpecCell } from "./photographer-spec-cell"
import { SpecClearButton } from "@/components/project/spec-clear-button"
import { ALL_SCOPES, resolveScopeSlugs } from "@/lib/publish-scope"
import { ProjectBrandsEditor } from "./project-brands-editor"
import { getPhotoDetections, requestPhotoDetections, type DetectionStatus, type PhotoDetection } from "./detection-actions"
import { DetectionReview, STATE_STYLE, detectionState } from "./detection-review"
import { OWNER_REVIEW_ENABLED } from "@/lib/recognition/flags"
import { PhotoBrandDots } from "@/components/project/photo-brand-dots"
import type { PhotoBrandTag } from "@/lib/projects/photo-brand-tags"
import { isAdminUser } from "@/lib/auth-utils"
import { trackProjectPublished, trackProfessionalInvited } from "@/lib/tracking"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import { Info, MailPlus, Pencil, ScanSearch, XCircle } from "lucide-react"
import { REJECTION_REASON_EMAIL_COPY, REJECTION_REASON_OPTIONS } from "@/lib/rejection-reasons"

type ProjectStatus = Enums<"project_status">
type ProjectLocationUpdate = Pick<
  TablesUpdate<"projects">,
  "address_formatted" | "address_city" | "address_region" | "latitude" | "longitude" | "share_exact_location" | "location"
>

const PROJECT_TOUR_STEPS: TourStep[] = [
  { anchor: "project-details",       titleKey: "details_title",       bodyKey: "details_body" },
  { anchor: "project-photo-tile",    titleKey: "photos_title",        bodyKey: "photos_body", placement: "top" },
  { anchor: "project-professionals", titleKey: "professionals_title", bodyKey: "professionals_body", placement: "bottom" },
  { anchor: "project-cover",         titleKey: "cover_title",         bodyKey: "cover_body" },
  { anchor: "project-submit",        titleKey: "submit_title",        bodyKey: "submit_body" },
]

// Position of the photo-tile step in PROJECT_TOUR_STEPS — parent uses
// this to know when to auto-open the room selector on the highlighted
// photo. Kept as a named constant so reordering the steps above stays
// obvious.
const PROJECT_TOUR_PHOTO_STEP = 1

const BLOCKED_EMAIL_DOMAINS = ["gmail.com", "hotmail.com", "yahoo.com", "outlook.com", "icloud.com"]
// Credited-professionals editor layout: "rows" is the compact management
// list; "grid" is the previous public-page-mirror cards. Same DOM and
// state either way — flip back to "grid" to roll back.
/**
 * Sortable wrapper for a photo tile. A render prop (not a wrapping
 * element) so the existing tile div stays the grid item — no extra DOM,
 * no layout change. Hooks can't run inside a .map callback, hence the
 * component boundary.
 */
function SortablePhoto({
  id,
  disabled,
  children,
}: {
  id: string
  disabled?: boolean
  children: (args: {
    setNodeRef: (node: HTMLElement | null) => void
    style: React.CSSProperties
    handleProps: Record<string, unknown>
    isDragging: boolean
  }) => React.ReactNode
}) {
  const { setNodeRef, transform, transition, attributes, listeners, isDragging } = useSortable({ id, disabled })
  return (
    <>
      {children({
        setNodeRef,
        style: {
          transform: CSS.Transform.toString(transform),
          transition,
          opacity: isDragging ? 0.4 : undefined,
          zIndex: isDragging ? 5 : undefined,
          cursor: disabled ? undefined : "grab",
          touchAction: disabled ? undefined : "manipulation",
        },
        handleProps: disabled ? {} : { ...attributes, ...listeners },
        isDragging,
      })}
    </>
  )
}

const CREDITS_EDIT_LAYOUT: "rows" | "grid" = "rows"

// Add-professional flow: "dialog" renders the draft card as a centered
// popup (bottom sheet on mobile); "inline" keeps the in-list draft row.
// Same DOM and state either way — flip to "inline" to roll back.
const CREDITS_ADD_FLOW: "dialog" | "inline" = "dialog"

// A credit's identity is the company. Changing it in place leaves the
// invite already sent to the previous firm — and their invites-sourced
// prospect row — pointing at this project with nothing in the credit
// list referencing them; deleting a credit cleans both up. So the wrong
// company is fixed by removing the credit and adding the right one.
// (The dialog's change-mode still works if this is flipped to true.)
const CREDITS_ALLOW_COMPANY_CHANGE = false

// Logo-less credits show their service's icon instead of gray initials.
// Rolling out per service — extend as icons are validated per category.
// (Was a per-slug allowlist for the service-icon fallback; every service
// resolves now, so the credit avatar is always meaningful.)

const EMAIL_REGEX = /^(?:[a-zA-Z0-9_'^&+-])+(?:\.(?:[a-zA-Z0-9_'^&+-])+)*@(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/


const getDomain = (email: string) => {
  const parts = email.split("@").map((part) => part.trim().toLowerCase())
  return parts.length === 2 ? parts[1] : ""
}

/** Resize an input to fit its value (or placeholder) exactly */
const autoSizeInput = (el: HTMLInputElement) => {
  const text = el.value || el.placeholder || ""
  const span = document.createElement("span")
  span.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font:inherit"
  el.parentElement?.appendChild(span)
  span.textContent = text
  el.style.width = `${span.offsetWidth + 1}px`
  span.remove()
}

type CategoriesRow = Tables<"categories">
type ProjectProfessionalRow = Tables<"project_professionals">
type ProfessionalSummaryRow = Tables<"mv_professional_summary">
type ProjectCategoryAttributeRow = Tables<"project_category_attributes">

type ProfessionalServiceOption = {
  id: string
  name: string
  slug: string | null
  parentName: string | null
  parentSortOrder: number | null
  sortOrder: number | null
}

type ProfessionalInviteSummary = {
  id: string
  serviceIds: string[]
  email: string
  status: ProjectProfessionalRow["status"]
  isOwner: boolean
  invitedAt: string
  respondedAt: string | null
  professionalId: string | null
  companyId: string | null
  companyName: string | null
  companyLogo: string | null
  primaryService: string | null
  projectsCount: number
  isListedCompany: boolean
  /** Account holder of a claimed company — the person who actually
   *  sees this credit on Arco. Null when nobody has claimed it. */
  ownerFirstName: string | null
  ownerFullName: string | null
  ownerEmail: string | null
}

type ProfessionalSectionData = {
  services: ProfessionalServiceOption[]
  selectedIds: string[]
  invitesByService: Record<string, ProfessionalInviteSummary[]>
  ownerInvite: ProfessionalInviteSummary | null
  serviceLoadError: string | null
}

declare global {
  interface Window {
    google: any
  }
}

const DEFAULT_MAP_CENTER = {
  lat: 52.3727598,
  lng: 4.8936041,
}
const DEFAULT_MAP_ZOOM = 12

const EMPTY_DETAILS_FORM: ProjectDetailsFormState = {
  category: "",
  projectType: "",
  buildingType: "",
  projectStyle: "",
  yearBuilt: "",
  projectTitle: "",
  projectDescription: "",
  address: "",
  latitude: null,
  longitude: null,
  city: "",
  region: "",
  shareExactLocation: false,
}

// Scope options. Stored in DB as the English display string (`value`) for
// compatibility with existing rows and the import flow. Rendered via the
// matching canonical slug (`slug`) so we can swap in a locale-aware label
// on the fly. See lib/project-translations.ts for the canonical set.
const SCOPE_OPTIONS: { slug: "new_build" | "renovation" | "interior_design"; value: string }[] = [
  { slug: "new_build", value: "New Build" },
  { slug: "renovation", value: "Renovation" },
  { slug: "interior_design", value: "Interior Design" },
]

const getSubtypeIconForSlug = (slug?: string | null) => {
  if (!slug) return null
  const key = slug.trim().toLowerCase()
  const Icon = SUBTYPE_ICON_MAP[key]
  return Icon ?? null
}

const resolveIconForFeatureOption = (feature?: FeatureOption | null) => {
  if (!feature) return Grid3x3
  const subtypeIcon = getSubtypeIconForSlug(feature.slug)
  if (subtypeIcon) return subtypeIcon
  if (feature.iconKey) {
    const icon = resolveProjectDetailsIcon(feature.iconKey)
    if (icon) return icon
  }
  return resolveFeatureIcon(feature.slug)
}

const isUuid = (value?: string | null): value is string =>
  Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))

type InviteStatusTranslator = (key: string) => string

const makeGetInviteStatusMeta = (tTeam: InviteStatusTranslator) => (invite: ProfessionalInviteSummary) => {
  if (invite.isOwner) {
    return {
      label: tTeam("invite_status_listing_owner"),
      className: "bg-surface text-foreground",
    }
  }

  switch (invite.status) {
    case "invited":
      return { label: tTeam("invite_status_invite_pending"), className: "bg-amber-100 text-amber-800" }
    case "listed":
      return { label: tTeam("invite_status_listed"), className: "bg-green-100 text-green-800" }
    case "live_on_page":
      return { label: tTeam("invite_status_active"), className: "bg-green-100 text-green-800" }
    case "unlisted":
      return { label: tTeam("invite_status_unlisted"), className: "bg-gray-100 text-gray-500" }
    case "removed":
      return { label: tTeam("invite_status_removed"), className: "bg-red-100 text-red-800" }
    case "rejected":
      return { label: tTeam("invite_status_opted_out"), className: "bg-red-100 text-red-800" }
    default:
      return { label: invite.status.replace(/_/g, " "), className: "bg-surface text-foreground" }
  }
}

const sanitizeString = (value?: string | null) => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

const extractCity = (
  components: Array<{ long_name: string; short_name: string; types: string[] }> = [],
) => {
  for (const component of components) {
    if (component.types.includes("locality") || component.types.includes("postal_town")) {
      return component.long_name
    }
  }
  return ""
}

const buildLocationUpdate = (state: ProjectDetailsFormState): ProjectLocationUpdate => {
  const address = sanitizeString(state.address)
  const city = sanitizeString(state.city)
  const region = sanitizeString(state.region)

  return {
    address_formatted: address,
    address_city: city,
    address_region: region,
    latitude: state.latitude,
    longitude: state.longitude,
    share_exact_location: state.shareExactLocation,
    location: city,
  }
}

/* ────────────────────────────────────────────────────────────────
   EditableTitle — isolated from parent re-renders so the browser's
   native contentEditable behaviour (cursor, selection, double-click)
   is never interrupted by React reconciliation.
   ──────────────────────────────────────────────────────────────── */
const EditableTitle = memo(function EditableTitle({
  initialValue,
  onSave,
  editLabel,
  placeholder,
}: {
  initialValue: string
  onSave: (value: string) => void
  editLabel: string
  placeholder: string
}) {
  const ecRef = useRef<HTMLDivElement>(null)
  const elRef = useRef<HTMLHeadingElement>(null)
  const savedValueRef = useRef(initialValue)

  // Set initial content once the DOM is ready
  useEffect(() => {
    if (elRef.current && initialValue && !elRef.current.textContent) {
      elRef.current.textContent = initialValue
      savedValueRef.current = initialValue
    }
  }, [initialValue])

  return (
    <div
      ref={ecRef}
      className="ec"
      style={{ display: "inline-block", width: "100%", marginBottom: 24 }}
    >
      <span className="ec-badge">
        <span className="ec-ico">
          <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ display: "inline-block", flexShrink: 0 }}>
            <path d="M11.5 1.5l3 3L5 14H2v-3z" />
          </svg>
        </span>
        <span className="ec-txt">{editLabel}</span>
      </span>
      <h1
        ref={elRef}
        className="arco-page-title"
        contentEditable
        suppressContentEditableWarning
        onPaste={handlePlainTextPaste}
        onDrop={handlePlainTextDrop}
        onFocus={() => ecRef.current?.classList.add("on")}
        onBlur={() => {
          ecRef.current?.classList.remove("on")
          const val = elRef.current?.textContent?.trim() ?? ""
          if (val && val !== savedValueRef.current) {
            savedValueRef.current = val
            onSave(val)
          }
        }}
        style={{ cursor: "text", outline: "none" }}
        data-placeholder={placeholder}
      />
    </div>
  )
})

export default function ListingEditorPage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const locale = useLocale()
  const t = useTranslations("project_edit")
  const tNav = useTranslations("project_edit.nav")
  const tActions = useTranslations("project_edit.actions")
  const tSpecs = useTranslations("project_edit.specs")
  const tPhoto = useTranslations("project_edit.photo_tour")
  const tLoc = useTranslations("project_edit.location")
  const tTeam = useTranslations("project_edit.team")
  const tDelete = useTranslations("project_edit.delete_project")
  const tSubmit = useTranslations("project_edit.submit_review")
  const tLowRes = useTranslations("project_edit.low_res")
  const tReject = useTranslations("project_edit.rejection")
  const tUpload = useTranslations("project_edit.upload_popup")
  const tToast = useTranslations("project_edit.toasts")
  const tErrors = useTranslations("project_edit.errors")
  const tValid = useTranslations("project_edit.validation")
  const tPreview = useTranslations("project_edit.preview")
  const tStatus = useTranslations("project_status")
  const tSpaces = useTranslations("spaces")
  const translateSpaceLabel = useCallback(
    (slug: string | null | undefined, fallback: string) => {
      if (!slug) return fallback
      try {
        const v = tSpaces(slug as never)
        return v && v !== slug ? v : fallback
      } catch {
        return fallback
      }
    },
    [tSpaces],
  )
  const ownerStatusOptions = useMemo(() => buildOwnerStatusOptions((k) => tStatus(k)), [tStatus])
  const getInviteStatusMeta = useMemo(() => makeGetInviteStatusMeta((k) => tTeam(k)), [tTeam])
  const importToastFiredRef = useRef(false)
  const [activeSection, setActiveSection] = useState("location")
  const [showStatusModal, setShowStatusModal] = useState(false)
  // Manual tour replay (teal link under the sub-nav) — increments to force a run.
  const [tourForceRun, setTourForceRun] = useState(0)
  // Expanded editorial body (translations.<locale>.seo_body) — rendered
  // behind "Read more" on the public page, editable below the intro here.
  const [seoBodyText, setSeoBodyText] = useState("")
  const [bodyCharCount, setBodyCharCount] = useState(0)
  const [bodyEditing, setBodyEditing] = useState(false)
  useEffect(() => {
    setBodyCharCount(countWords(seoBodyText))
  }, [seoBodyText])

  const [currentStatusValue, setCurrentStatusValue] = useState<ContributorStatus | "">("")
  const [selectedStatus, setSelectedStatus] = useState<ContributorStatus | "">("")
  const [projectSlug, setProjectSlug] = useState<string | null>(null)
  const [projectStatus, setProjectStatus] = useState<ProjectStatus | null>(null)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [isEditMode, setIsEditMode] = useState(false)
  const [showEditConfirmModal, setShowEditConfirmModal] = useState(false)

  // ── Admin review mode ──────────────────────────────────────────────────────
  const isAdminReview = searchParams.get("review") === "1"
  const focusSection = searchParams.get("focus")
  const [isAdmin, setIsAdmin] = useState(false)
  // Wonen of arco public (migratie 384): bepaalt de types en ruimtes hieronder.
  const [projectSector, setProjectSector] = useState<"residential" | "public">("residential")
  // De plek van een public project: het hotel, restaurant, de winkel (migratie 390).
  const [venue, setVenue] = useState<{ name: string; placeId: string | null; website: string | null }>({ name: "", placeId: null, website: null })
  const [venueQuery, setVenueQuery] = useState("")
  const [venueResults, setVenueResults] = useState<Array<{ placeId: string; name: string; city: string | null }>>([])
  const [isVenueSearching, setIsVenueSearching] = useState(false)
  const venueSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Admin-zijn van de kijker, los van ?review: schakelt admin-only delen
  // van de editor (merken) aan bij elk bezoek, niet alleen in review.
  const [viewerIsAdmin, setViewerIsAdmin] = useState(false)
  const [isApproving, setIsApproving] = useState(false)
  const [showRejectModal, setShowRejectModal] = useState(false)
  const [rejectionReason, setRejectionReason] = useState("")
  // The reason this project was rejected, as stored. Distinct from the
  // field above, which is what an ADMIN types while rejecting — same
  // word, opposite direction. The owner never saw this: it was in the
  // database and in their email, and nowhere on the screen where they
  // would fix it.
  const [storedRejectionReason, setStoredRejectionReason] = useState<string | null>(null)
  const [showRejectedNotice, setShowRejectedNotice] = useState(false)
  // Once per visit, not once per render. The project loads, the status
  // arrives, and the notice opens — but switching between Details,
  // Foto's and Professionals must not reopen a dialog somebody just
  // closed, and neither must a save.
  const rejectedNoticeShown = useRef(false)
  const [selectedRejectionReasons, setSelectedRejectionReasons] = useState<string[]>([])
  // Which reason has its "this is what the email says" popover open.
  const [openReasonInfo, setOpenReasonInfo] = useState<string | null>(null)

  useEffect(() => {
    if (!openReasonInfo) return
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement)?.closest(".reject-reason-row")) setOpenReasonInfo(null)
    }
    document.addEventListener("click", close)
    return () => document.removeEventListener("click", close)
  }, [openReasonInfo])
  const [isRejecting, setIsRejecting] = useState(false)
  const [reviewQueue, setReviewQueue] = useState<string[]>([])

  // ── Delete project ─────────────────────────────────────────────────────────

  // ── New state for redesigned layout ───────────────────────────────────────
  // activeEditField state removed — title/desc .ec "on" class is now managed
  // imperatively via refs to avoid re-renders that disrupt cursor/selection.
  const [editSaveStatus, setEditSaveStatus] = useState<"idle" | "saving" | "saved">("idle")
  const [activeEditFeature, setActiveEditFeature] = useState<string | null>(null)
  const [photoMoveMenuId, setPhotoMoveMenuId] = useState<string | null>(null)
  const [photoDeleteConfirmId, setPhotoDeleteConfirmId] = useState<string | null>(null)
  const photoDragItemRef = useRef<string | null>(null)
  const photoDragOverRef = useRef<string | null>(null)
  const [uploadTracker, setUploadTracker] = useState<Array<{ name: string; thumbnail: string; status: "pending" | "uploading" | "done" | "error"; error?: string }>>([])
  const [showUploadPopup, setShowUploadPopup] = useState(false)
  const [showCoverPicker, setShowCoverPicker] = useState(false)
  const [coverFocusOverride, setCoverFocusOverride] = useState<{ id: string; x: number; y: number } | null>(null)
  const [editingSpecBar, setEditingSpecBar] = useState<string | null>(null)
  const [specScope, setSpecScope] = useState("")
  // Deelproject of project. Geen aparte vraag: het scopevak beslist. Een
  // scope (renovatie) maakt het een project, een ruimte (keuken) een
  // deelproject. Welke opties het vak biedt volgt uit de publiceerstand
  // van de diensten van het bedrijf dat eigenaar is (migratie 297/301).
  const [projectKind, setProjectKind] = useState<"project" | "partial">("project")
  const [primarySpaceId, setPrimarySpaceId] = useState<string | null>(null)
  const [publishOptions, setPublishOptions] = useState<{ scopes: boolean; scopeSlugs: string[]; spaces: Array<{ id: string; slug: string }> }>({ scopes: true, scopeSlugs: [...ALL_SCOPES], spaces: [] })

  // City lookup state (specs bar location)
  const [cityQuery, setCityQuery] = useState("")
  const [cityResults, setCityResults] = useState<Array<{ placeId: string; mainText: string; secondaryText: string; isProvince?: boolean }>>([])
  const [isCitySearching, setIsCitySearching] = useState(false)
  const citySearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cityServiceRef = useRef<any>(null)
  const descEditRef = useRef<HTMLParagraphElement>(null)
  const descEcRef = useRef<HTMLDivElement>(null)
  const editSaveTimerRef = useRef<ReturnType<typeof setTimeout>>()


  // Location state variables
  const [locationData, setLocationData] = useState({
    address: "",
    shareExactLocation: false,
  })
  const [addressInputValue, setAddressInputValue] = useState("")
  const [isMapsApiLoaded, setIsMapsApiLoaded] = useState(false)
  const [mapsError, setMapsError] = useState<string | null>(null)
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const mapInstanceRef = useRef<any>(null)
  const markerRef = useRef<any>(null)
  const autocompleteRef = useRef<any>(null)
  const geocoderRef = useRef<any>(null)
  const googleMapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY

  const supabase = useMemo(() => getBrowserSupabaseClient(), [])
  const { error: entitlementsError } = useCompanyEntitlements()
  const rawProjectId = params?.id
  const projectId = useMemo(
    () => (Array.isArray(rawProjectId) ? rawProjectId[0] : (rawProjectId as string | undefined) ?? null),
    [rawProjectId],
  )

  // ── Productherkenning (migratie 332), alleen admins ─────────────────
  // De herkende producten als stippen op de fototegels. Zolang er foto's
  // in de wachtrij of bij Claude staan, elke 30 seconden opnieuw kijken.
  const [hasProjectAccess, setHasProjectAccess] = useState(false)
  // Admins altijd; eigenaren zodra OWNER_REVIEW_ENABLED aan staat.
  const reviewerIsAdmin = isAdmin || viewerIsAdmin
  // Admins zetten een concept zelf live in plaats van het in te dienen.
  const adminPublishes = reviewerIsAdmin
  const showDetections = (reviewerIsAdmin || (OWNER_REVIEW_ENABLED && hasProjectAccess)) && Boolean(projectId)
  const [detections, setDetections] = useState<PhotoDetection[]>([])
  const [detectionStatus, setDetectionStatus] = useState<DetectionStatus | null>(null)
  const [isRequestingDetections, setIsRequestingDetections] = useState(false)
  const loadDetections = useCallback(async () => {
    if (!projectId) return
    const res = await getPhotoDetections(projectId)
    if ("error" in res) return
    setDetections(res.detections)
    setDetectionStatus(res.status)
  }, [projectId])
  useEffect(() => { if (showDetections) void loadDetections() }, [showDetections, loadDetections])
  // Voortgang in twee helften: foto's analyseren en producten koppelen.
  // Foto's die nog nooit in de wachtrij stonden (later toegevoegd) zijn
  // "unstarted": dan is de knop weer "Producten herkennen".
  const detectionProgress = useMemo(() => {
    if (!detectionStatus) return null
    const s = detectionStatus
    const analysed = s.done + s.failed
    const unstarted = Math.max(0, s.total - analysed - s.pending)
    const ai = detections.filter((d) => d.source === "ai")
    const unmatched = ai.filter((d) => d.matchStatus === null || d.matchStatus === "submitted").length
    const busy = s.pending > 0 || unmatched > 0
    const queued = s.total - unstarted
    const photoPart = queued ? analysed / queued : 1
    const matchPart = s.pending > 0 && ai.length === 0 ? 0 : ai.length ? (ai.length - unmatched) / ai.length : 1
    return { busy, unstarted, pct: Math.min(99, Math.floor(50 * photoPart + 50 * matchPart)) }
  }, [detectionStatus, detections])
  useEffect(() => {
    if (!showDetections || !detectionProgress?.busy) return
    const timer = setInterval(() => void loadDetections(), 15_000)
    return () => clearInterval(timer)
  }, [showDetections, detectionProgress?.busy, loadDetections])
  // Stippen op de tegels: kleur naar de toestand (te beoordelen, goedgekeurd,
  // …); een klik opent de beoordeling op dat product. Verborgen: geen stip.
  const detectionTagsByPhoto = useMemo(() => {
    const byPhoto = new Map<string, PhotoBrandTag[]>()
    for (const d of detections) {
      const state = detectionState(d)
      if (state === "hidden") continue
      const s = d.suggestion
      const tag: PhotoBrandTag = {
        id: d.id, x: d.x, y: d.y,
        title: `${d.rank}. ${s ? s.productName ?? s.collectionName ?? s.brandName : d.kindName ?? d.label}`,
        subtitle: STATE_STYLE[state].label,
        logoUrl: null, imageUrl: null, href: null, external: false,
        color: STATE_STYLE[state].color,
      }
      byPhoto.set(d.photoId, [...(byPhoto.get(d.photoId) ?? []), tag])
    }
    return byPhoto
  }, [detections])
  const [reviewAt, setReviewAt] = useState<{ photoId: string; detectionId?: string | null } | null>(null)
  const openReview = useCallback((detectionId?: string) => {
    const d = detectionId
      ? detections.find((x) => x.id === detectionId)
      : detections.find((x) => { const s = detectionState(x); return s === "review" || s === "open" }) ?? detections[0]
    if (d) setReviewAt({ photoId: d.photoId, detectionId: d.id })
  }, [detections])
  // ?products=review (vanuit /admin/projects): de productkiezer meteen open,
  // één keer, zodra de stippen er zijn.
  const autoOpenedReview = useRef(false)
  useEffect(() => {
    if (autoOpenedReview.current || searchParams.get("products") !== "review" || detections.length === 0) return
    autoOpenedReview.current = true
    openReview()
  }, [searchParams, detections, openReview])
  const requestDetections = async (force: boolean) => {
    if (!projectId) return
    setIsRequestingDetections(true)
    const res = await requestPhotoDetections(projectId, force)
    setIsRequestingDetections(false)
    if ("error" in res) { toast.error(res.error); return }
    toast.success(res.queued ? `${res.queued} foto's in de wachtrij` : "Alle foto's zijn al geanalyseerd")
    void loadDetections()
  }

  const {
    categoryOptions,
    projectTypeOptionsByCategory,
    isLoadingTaxonomy,
    taxonomyError,
    projectTaxonomyError,
    projectStyleOptions,
    buildingTypeOptions,
  } = useProjectTaxonomyOptions(supabase, projectSector)

  const [detailsForm, setDetailsForm] = useState<ProjectDetailsFormState>({ ...EMPTY_DETAILS_FORM })
  const detailsFormRef = useRef<ProjectDetailsFormState>(EMPTY_DETAILS_FORM)
  const [detailsErrors, setDetailsErrors] = useState<Record<string, string>>({})
  const [detailsLoading, setDetailsLoading] = useState(true)
  const [detailsLoadError, setDetailsLoadError] = useState<string | null>(null)
  const [detailsSaving, setDetailsSaving] = useState(false)
  const [detailsFeedback, setDetailsFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null)
  const [detailsOpenDropdown, setDetailsOpenDropdown] = useState<ProjectDetailsSelectField | null>(null)
  const [detailsLastSavedAt, setDetailsLastSavedAt] = useState<Date | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [locationSaving, setLocationSaving] = useState(false)
  const [isSubmittingForReview, setIsSubmittingForReview] = useState(false)
  const [generatingDesc, setGeneratingDesc] = useState(false)
  // Counters track WORDS (the intro/body guidance is word-based:
  // 60-80 intro + 140-200 body), combined across both parts.
  const countWords = (sTxt: string) => {
    const trimmed = sTxt.trim()
    return trimmed ? trimmed.split(/\s+/).length : 0
  }

  // ── Dynamic "Lees meer" split ─────────────────────────────────────
  // The divider is a computed cut, not a manual one: on blur the full
  // text (intro + body) is re-split at the sentence/paragraph boundary
  // closest to INTRO_TARGET words, constrained to [INTRO_MIN, INTRO_MAX].
  // Overflow flows down into the body; a starved intro pulls text back
  // up. Running only on blur keeps the cursor stable while typing, and
  // cutting exclusively on boundaries means no sentence is ever split.
  const INTRO_MIN = 40
  const INTRO_MAX = 100
  const INTRO_TARGET = 75
  const rebalanceIntroBody = useCallback((full: string): { intro: string; body: string } => {
    const text = full.replace(/\s*\n\s*\n\s*/g, "\n\n").trim()
    if (!text) return { intro: "", body: "" }
    if (countWords(text) <= INTRO_MAX) return { intro: text.replace(/\n\n/g, " "), body: "" }
    // Candidate cut points: after sentence ends, and at paragraph breaks.
    const candidates: number[] = []
    const sentenceRe = /[.!?\u2026]["')\]]?(?=\s|$)/g
    let m: RegExpExecArray | null
    while ((m = sentenceRe.exec(text))) candidates.push(m.index + m[0].length)
    const paraRe = /\n\n/g
    while ((m = paraRe.exec(text))) candidates.push(m.index)
    candidates.sort((a, b) => a - b)
    if (candidates.length === 0) return { intro: text, body: "" }
    let best: number | null = null
    let bestScore = Infinity
    for (const c of candidates) {
      const w = countWords(text.slice(0, c))
      if (w < INTRO_MIN) continue
      if (w > INTRO_MAX) break
      const score = Math.abs(w - INTRO_TARGET)
      if (score < bestScore) { bestScore = score; best = c }
    }
    // No boundary inside the window: sentence integrity beats the window —
    // cut at the first boundary (intro runs slightly long rather than
    // splitting a sentence).
    if (best === null) best = candidates[0]
    const intro = text.slice(0, best).trim().replace(/\n\n/g, " ")
    const body = text.slice(best).trim()
    return { intro, body }
  }, [])
  const [descCharCount, setDescCharCount] = useState(() => countWords(detailsForm.projectDescription ?? ""))
  // Keep the intro count in sync with async hydration / regenerate —
  // it otherwise stayed 0 until the first keystroke, so the combined
  // counter under-read by the intro's length.
  useEffect(() => {
    setDescCharCount(countWords(getPlainTextFromHtml(detailsForm.projectDescription)))
  }, [detailsForm.projectDescription])
  const [descEditing, setDescEditing] = useState(false)
  const autoGenerateDescTriggered = useRef(false)
  const [showSubmitReviewPopup, setShowSubmitReviewPopup] = useState(false)
  const [highlightMissingFields, setHighlightMissingFields] = useState(false)

  const {
    uploadedPhotos,
    featurePhotos,
    orderedFeatureOptions,
    selectedFeatures,
    displayFeatureIds,
    dragOver,
    modalDragOver,
    openMenuId,
    setOpenMenuId,
    showAddMenu,
    setShowAddMenu,
    showAddFeatureModal,
    setShowAddFeatureModal,
    showPhotoSelector,
    openPhotoSelector,
    cancelPhotoSelection,
    saveSelectedPhotos,
    tempSelectedFeatures,
    toggleTempFeature,
    saveNewFeatures,
    deleteFeature,
    movePhotoToSpace,
    tempSelectedPhotos,
    setTempSelectedPhotos,
    toggleTempPhoto,
    tempCoverPhoto,
    tempFeatureTagline,
    tempFeatureHighlight,
    setTempCoverPhoto,
    setTempFeatureTagline,
    setTempFeatureHighlight,
    isUploading,
    isSavingFeatures,
    isSavingSelection,
    isLoadingProject,
    isLoadingFeatures,
    uploadErrors,
    modalUploadErrors,
    featureError,
    featureMutationError,
    projectLoadError: photoProjectLoadError,
    getFeatureDisplay,
    getFeaturePhotoCount,
    getFeatureCoverPhoto,
    getSelectablePhotos,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleFileUpload,
    handleModalFileUpload,
    handleModalDrop,
    handleModalDragOver,
    handleModalDragLeave,
    setCoverPhoto,
    reorderFeaturePhotos,
    deletePhoto,
    deletePhotos,
    handlePhotoDragStart,
    handlePhotoDragOver,
    handlePhotoDropOnCard,
    handlePhotoDragEnd,
    resetModalUploadErrors,
  } = useProjectPhotoTour({ supabase, projectId: hasProjectAccess ? projectId : null, sector: projectSector })

  // Multi-select on the photo grid. A Set of ids, the same shape the
  // admin tables use — and the anchor for shift-click, so a range can
  // be taken without clicking every tile in it.
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(new Set())
  const [lastPickedPhotoId, setLastPickedPhotoId] = useState<string | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  // Ruimte van de hele selectie wijzigen. `busy` houdt de knop vast
  // zolang de foto's één voor één verhuizen — zonder dat kon je er
  // tijdens de rit een tweede ruimte overheen kiezen.
  const [bulkSpaceOpen, setBulkSpaceOpen] = useState(false)
  const [bulkSpaceBusy, setBulkSpaceBusy] = useState(false)

  const statusModalProject = useMemo(() => {
    const coverPhotoUrl =
      getFeatureCoverPhoto(BUILDING_FEATURE_ID) ??
      getFeatureCoverPhoto(ADDITIONAL_FEATURE_ID) ??
      uploadedPhotos[0]?.url ??
      "/placeholder.svg"

    const descriptorParts = [detailsForm.projectStyle, detailsForm.city, detailsForm.region]
      .filter((value): value is string => Boolean(value && value.trim().length > 0))
      .map((value) => value.trim())

    return {
      title: detailsForm.projectTitle?.trim() || t("untitled_project"),
      descriptor: descriptorParts.join(" • ") || "Add project details",
      coverImageUrl: coverPhotoUrl,
    }
  }, [
    detailsForm.city,
    detailsForm.projectStyle,
    detailsForm.projectTitle,
    detailsForm.region,
    getFeatureCoverPhoto,
    uploadedPhotos,
  ])

  const isPendingAdminReview = projectStatus === "in_progress"
  const limitReachedForNewActivation = false
  const selectedStatusOption = useMemo(
    () => ownerStatusOptions.find((option) => option.value === selectedStatus),
    [ownerStatusOptions, selectedStatus],
  )
  const canSaveStatus = Boolean(selectedStatusOption) && !isPendingAdminReview

  const currentFeatureDisplay = useMemo(
    () => (showPhotoSelector ? getFeatureDisplay(showPhotoSelector) : null),
    [getFeatureDisplay, showPhotoSelector],
  )

  const modalTaglineInputId = showPhotoSelector ? `feature-tagline-${showPhotoSelector}` : "feature-tagline"
  const modalHighlightToggleId = showPhotoSelector ? `feature-highlight-${showPhotoSelector}` : "feature-highlight"

  const selectablePhotos = useMemo(
    () => getSelectablePhotos(showPhotoSelector),
    [getSelectablePhotos, showPhotoSelector],
  )


  // Load the owner's project_professionals status for the status modal
  useEffect(() => {
    if (!projectId || !userId) return
    let cancelled = false
    const loadOwnerPPStatus = async () => {
      const { data } = await supabase
        .from("project_professionals")
        .select("status")
        .eq("project_id", projectId)
        .eq("is_project_owner", true)
        .maybeSingle()
      if (!cancelled && data?.status) {
        const ppStatus = data.status as ContributorStatus
        setCurrentStatusValue(ppStatus)
        setSelectedStatus(ppStatus)
      }
    }
    void loadOwnerPPStatus()
    return () => { cancelled = true }
  }, [projectId, userId, supabase])

  useEffect(() => {
    if (showStatusModal) {
      setSelectedStatus(currentStatusValue || "")
    }
  }, [currentStatusValue, showStatusModal])

  useEffect(() => {
    detailsFormRef.current = detailsForm
  }, [detailsForm])

  useEffect(() => {
    setAddressInputValue(detailsForm.address ?? "")
  }, [detailsForm.address])

  useEffect(() => {
    const MAX_RETRIES = 50 // 5 seconds total (50 * 100ms)
    let retryCount = 0
    let timeoutId: NodeJS.Timeout | null = null
    let cancelled = false

    const checkMapsLoaded = () => {
      if (cancelled) return // Early exit if component unmounted

      if (window.google?.maps?.marker?.AdvancedMarkerElement) {
        setIsMapsApiLoaded(true)
        setMapsError(null)
        return
      }

      retryCount++

      if (retryCount >= MAX_RETRIES) {
        setMapsError(tLoc("map_failed_load"))
        return
      }

      timeoutId = setTimeout(checkMapsLoaded, 100)
    }

    checkMapsLoaded()

    // Cleanup function to prevent memory leaks and setState on unmounted component
    return () => {
      cancelled = true
      if (timeoutId) {
        clearTimeout(timeoutId)
      }
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    const loadUser = async () => {
      const { data, error } = await supabase.auth.getUser()
      if (cancelled) {
        return
      }

      if (error) {
        setDetailsFeedback({ type: "error", message: error.message })
        return
      }

      setUserId(data.user?.id ?? null)
    }

    void loadUser()

    return () => {
      cancelled = true
    }
  }, [supabase])

  // Admin detection on every visit — the tour-replay link (and other
  // admin-only affordances) show outside review mode too; previously
  // isAdmin was only computed under ?review, so the link vanished on
  // published projects for admins.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    void supabase
      .from("profiles")
      .select("user_types")
      .eq("id", userId)
      .maybeSingle()
      .then(({ data }) => {
        const types = (data as { user_types?: string[] | null } | null)?.user_types ?? null
        if (!cancelled) setIsAdmin(Array.isArray(types) && types.includes("admin"))
      })
    return () => { cancelled = true }
  }, [userId, supabase])

  // ── Admin review: check admin status and load review queue ─────────────────
  useEffect(() => {
    if (!isAdminReview || !userId) return
    let cancelled = false
    const loadAdminReviewData = async () => {
      // Check admin
      const { data: profile } = await supabase
        .from("profiles")
        .select("user_types")
        .eq("id", userId)
        .maybeSingle()
      const types = (profile as any)?.user_types as string[] | null
      if (!cancelled) setIsAdmin(Array.isArray(types) && types.includes("admin"))

      // Load review queue (all in_progress projects)
      const { data: reviewProjects } = await supabase
        .from("projects")
        .select("id")
        .eq("status", "in_progress")
        .order("created_at", { ascending: true })
      if (!cancelled && reviewProjects) {
        setReviewQueue(reviewProjects.map((p) => p.id))
      }
    }
    void loadAdminReviewData()
    return () => { cancelled = true }
  }, [isAdminReview, userId, supabase])

  useEffect(() => {
    setHasProjectAccess(false)
    setProjectSlug(null)
    setProjectStatus(null)

    if (!projectId) {
      setDetailsLoading(false)
      setDetailsLoadError(tErrors("project_not_found"))
      return
    }

    if (!userId) {
      return
    }

    let cancelled = false

    const hydrateDetails = async () => {
      setDetailsLoading(true)
      setDetailsFeedback(null)
      setDetailsLoadError(null)

      const { data: project, error } = await supabase
        .from("projects")
        .select(
          "id, client_id, title, description, translations, project_type, project_type_category_id, building_type, project_year, style_preferences, address_formatted, address_city, address_region, latitude, longitude, share_exact_location, updated_at, status, slug, rejection_reason, kind, primary_space_id",
        )
        .eq("id", projectId)
        .maybeSingle()

      if (cancelled) {
        return
      }

      if (error || !project) {
        setDetailsLoadError(error?.message ?? tErrors("load_project_failed"))
        setDetailsLoading(false)
        return
      }

      // Check access: admin, project owner (client_id),
      // or their company is linked as project owner via project_professionals
      const { data: userProfile } = await supabase
        .from("profiles")
        .select("user_types")
        .eq("id", userId)
        .maybeSingle()

      const viewerAdmin = isAdminUser(userProfile?.user_types)
      if (!cancelled) setViewerIsAdmin(viewerAdmin)
      let hasAccess = viewerAdmin || project.client_id === userId
      if (!hasAccess) {
        // Check if the user's company owns this project. Company links come
        // from three sources: the legacy professionals row, companies they
        // OWN, and active company_contacts memberships (the current team
        // model — members invited via /dashboard/team only exist here).
        const [{ data: proData }, { data: ownedData }, { data: contactData }] = await Promise.all([
          supabase.from("professionals").select("company_id").eq("user_id", userId),
          supabase.from("companies").select("id").eq("owner_id", userId),
          supabase
            .from("company_contacts")
            .select("company_id, person:persons!inner(auth_user_id)")
            .eq("person.auth_user_id", userId)
            .in("role", ["owner", "admin", "member"])
            .eq("status", "active"),
        ])
        const companyIds = Array.from(new Set([
          ...(proData ?? []).map((r: any) => r.company_id),
          ...(ownedData ?? []).map((r: any) => r.id),
          ...(contactData ?? []).map((r: any) => r.company_id),
        ].filter(Boolean)))
        if (companyIds.length > 0) {
          const { data: ppData } = await supabase
            .from("project_professionals")
            .select("id")
            .eq("project_id", projectId)
            .in("company_id", companyIds)
            .eq("is_project_owner", true)
            .limit(1)
          if (ppData && ppData.length > 0) hasAccess = true
        }
      }
      if (!hasAccess) {
        setDetailsLoadError(tErrors("no_access"))
        setDetailsLoading(false)
        return
      }
      setHasProjectAccess(true)

      const { data: categoryRows } = await supabase
        .from("project_categories")
        .select("category_id, is_primary")
        .eq("project_id", project.id)

      const primaryCategoryId = categoryRows?.find((row) => row.is_primary)?.category_id ?? ""
      const parentCategoryId = categoryRows?.find((row) => !row.is_primary)?.category_id ?? ""
      const projectTypeValue = project.project_type_category_id || project.project_type || ""

      const hydratedState: ProjectDetailsFormState = {
        category: parentCategoryId || projectTypeValue,
        projectType: primaryCategoryId || projectTypeValue,
        buildingType: project.building_type ?? "",
        projectStyle: project.style_preferences?.[0] ?? "",
        yearBuilt: project.project_year ? String(project.project_year) : "",
        projectTitle: getProjectTranslation(project, "title", locale) || project.title || "",
        projectDescription: getProjectTranslation(project, "description", locale) || project.description || "",
        address: project.address_formatted ?? "",
        latitude: project.latitude ?? null,
        longitude: project.longitude ?? null,
        city: project.address_city ?? "",
        region: project.address_region ?? "",
        shareExactLocation: project.share_exact_location ?? false,
      }

      if (!cancelled) {
        setSeoBodyText(getProjectTranslation(project, "seo_body", locale))
        setProjectSlug(project.slug ?? null)
        const status = (project.status as ProjectStatus | null) ?? null
        setProjectStatus(status)
        // Los opgehaald: de gegenereerde types kennen de kolom nog niet (migratie 384).
        void (supabase as any).from("projects").select("sector, venue_name, venue_place_id, venue_website").eq("id", project.id).maybeSingle()
          .then(({ data: sectorRow }: { data: { sector?: string | null; venue_name?: string | null; venue_place_id?: string | null; venue_website?: string | null } | null }) => {
            if (cancelled) return
            setProjectSector(sectorRow?.sector === "public" ? "public" : "residential")
            setVenue({ name: sectorRow?.venue_name ?? "", placeId: sectorRow?.venue_place_id ?? null, website: sectorRow?.venue_website ?? null })
          })
        const storedReason = (project as { rejection_reason?: string | null }).rejection_reason ?? null
        setStoredRejectionReason(storedReason)
        // Admins reviewing somebody else's work do not need telling.
        if (status === "rejected" && !isAdminReview && !rejectedNoticeShown.current) {
          rejectedNoticeShown.current = true
          setShowRejectedNotice(true)
        }
        setDetailsForm(hydratedState)
        setSpecScope(project.project_type ?? "")
        setProjectKind(((project as { kind?: string | null }).kind === "partial") ? "partial" : "project")
        setPrimarySpaceId(((project as { primary_space_id?: string | null }).primary_space_id) ?? null)
        setLocationData({
          address: project.address_formatted ?? "",
          shareExactLocation: project.share_exact_location ?? false,
        })
        setDetailsLastSavedAt(project.updated_at ? new Date(project.updated_at) : null)
        setDetailsLoading(false)
        setDetailsLoadError(null)
      }
    }

    void hydrateDetails()

    return () => {
      cancelled = true
    }
  }, [projectId, supabase, userId])

  // Show a one-time welcome toast when arriving from the URL import flow
  useEffect(() => {
    if (importToastFiredRef.current) return
    if (searchParams?.get("from") !== "import") return
    importToastFiredRef.current = true
    toast.success(tToast("import_success_title"), {
      description: tToast("import_success_description"),
      duration: 8000,
    })
  }, [searchParams])

  // Mark upload tracker entries as done/error when upload finishes, and
  // surface a toast with the first distinct error reason so users see
  // what went wrong without inspecting individual tiles.
  const prevIsUploadingRef = useRef(false)
  useEffect(() => {
    if (prevIsUploadingRef.current && !isUploading && showUploadPopup) {
      // Build a set of filenames that had errors
      const errorFileNames = new Set<string>()
      for (const err of uploadErrors) {
        const match = err.match(/^(.+?):/)
        if (match) errorFileNames.add(match[1])
      }
      setUploadTracker(prev => prev.map(f => {
        if (f.status !== "uploading") return f
        const hasError = errorFileNames.has(f.name)
        return hasError
          ? { ...f, status: "error", error: uploadErrors.find(e => e.startsWith(f.name + ":")) ?? "Upload failed" }
          : { ...f, status: "done" }
      }))

      if (uploadErrors.length > 0) {
        // Pick the first distinct human-readable reason to show in the toast.
        // Reasons look like "filename.jpg: reason text" — strip the prefix.
        const reasons = new Set<string>()
        for (const err of uploadErrors) {
          const reason = err.includes(":") ? err.slice(err.indexOf(":") + 1).trim() : err
          if (reason) reasons.add(reason)
        }
        const firstReason = reasons.values().next().value ?? "Upload failed"
        const failedCount = Array.from(errorFileNames).length
        toast.error(
          tToast("upload_failed_count", { count: failedCount }),
          { description: firstReason },
        )
      }
    }
    prevIsUploadingRef.current = isUploading
  }, [isUploading, uploadErrors, showUploadPopup])

  // Auto-close upload popup when all succeeded
  useEffect(() => {
    if (!showUploadPopup) return
    const allDone = uploadTracker.length > 0 && uploadTracker.every(f => f.status === "done" || f.status === "error")
    if (!allDone) return
    const hasErrors = uploadTracker.some(f => f.status === "error")
    if (!hasErrors) {
      const timer = setTimeout(() => {
        setShowUploadPopup(false)
        setUploadTracker(prev => { prev.forEach(f => URL.revokeObjectURL(f.thumbnail)); return [] })
      }, 1500)
      return () => clearTimeout(timer)
    }
  }, [showUploadPopup, uploadTracker])

  // Keep activeSection as "location" for map initialization in the new layout
  useEffect(() => {
    setActiveSection("location")
  }, [])

  useEffect(() => {
    if (activeSection !== "location") {
      return
    }

    if (!googleMapsApiKey) {
      return
    }

    if (!isMapsApiLoaded) {
      return
    }

    if (typeof window === "undefined" || !window.google?.maps || !mapContainerRef.current) {
      setMapsError("Google Maps failed to initialize. Refresh the page to try again.")
      return
    }

    setMapsError(null)

    const startPosition =
      detailsForm.latitude !== null && detailsForm.longitude !== null
        ? { lat: detailsForm.latitude, lng: detailsForm.longitude }
        : DEFAULT_MAP_CENTER

    if (!mapInstanceRef.current) {
      const map = new window.google.maps.Map(mapContainerRef.current, {
        center: startPosition,
        zoom: detailsForm.latitude !== null ? 15 : DEFAULT_MAP_ZOOM,
        mapTypeControl: true,
        fullscreenControl: false,
        streetViewControl: false,
        zoomControl: true,
        mapId: process.env.NEXT_PUBLIC_GOOGLE_MAP_ID, // Required for AdvancedMarkerElement
      })

      mapInstanceRef.current = map

      const marker = new window.google.maps.marker.AdvancedMarkerElement({
        map,
        position: startPosition,
        gmpDraggable: true,
      })

      markerRef.current = marker
      geocoderRef.current = new window.google.maps.Geocoder()

      marker.addListener("dragend", () => {
        const position = marker.position
        if (!position) {
          return
        }

        // Handle both LatLng and LatLngLiteral types
        const { lat, lng } = position instanceof google.maps.LatLng
          ? position.toJSON()
          : position

        setDetailsForm((prev) => ({
          ...prev,
          latitude: lat,
          longitude: lng,
        }))

        const geocoder = geocoderRef.current ?? new window.google.maps.Geocoder()
        geocoderRef.current = geocoder

        geocoder.geocode({ location: { lat, lng } }, (results: any[], status: string) => {
          if (status === "OK" && results?.length) {
            const primary = results[0]
            const formattedAddress = primary.formatted_address ?? ""
            const city = extractCity(primary.address_components ?? [])

            setDetailsForm((prev) => ({
              ...prev,
              address: formattedAddress,
              latitude: lat,
              longitude: lng,
              city,
            }))
            setLocationData((prev) => ({
              ...prev,
              address: formattedAddress,
            }))
            setAddressInputValue(formattedAddress)
            setDetailsErrors((prev) => {
              if (!prev.address) {
                return prev
              }
              const next = { ...prev }
              delete next.address
              return next
            })
          }
        })
      })
    } else {
      const marker = markerRef.current
      if (marker) {
        marker.position = startPosition
      }
      if (mapInstanceRef.current) {
        mapInstanceRef.current.setCenter(startPosition)
        mapInstanceRef.current.setZoom(detailsForm.latitude !== null ? 15 : DEFAULT_MAP_ZOOM)
      }
    }

    if (!autocompleteRef.current && searchInputRef.current) {
      const autocomplete = new window.google.maps.places.Autocomplete(searchInputRef.current, {
        fields: ["formatted_address", "geometry", "address_components"],
        types: ["geocode"],
      })

      autocompleteRef.current = autocomplete

      autocomplete.addListener("place_changed", () => {
        const place = autocomplete.getPlace()
        if (!place || !place.geometry?.location) {
          return
        }

        const location = place.geometry.location
        const lat = location.lat()
        const lng = location.lng()

        const formattedAddress = place.formatted_address ?? ""
        const city = extractCity(place.address_components ?? [])

        setDetailsForm((prev) => ({
          ...prev,
          address: formattedAddress,
          latitude: lat,
          longitude: lng,
          city,
        }))
        setLocationData((prev) => ({
          ...prev,
          address: formattedAddress,
        }))
        setAddressInputValue(formattedAddress)
        setDetailsErrors((prev) => {
          if (!prev.address) {
            return prev
          }
          const next = { ...prev }
          delete next.address
          return next
        })

        if (markerRef.current) {
          markerRef.current.position = { lat, lng }
        }

        if (mapInstanceRef.current) {
          if (place.geometry.viewport) {
            mapInstanceRef.current.fitBounds(place.geometry.viewport)
          } else {
            mapInstanceRef.current.panTo({ lat, lng })
            mapInstanceRef.current.setZoom(15)
          }
        }
      })
    }
  }, [
    activeSection,
    detailsForm.latitude,
    detailsForm.longitude,
    googleMapsApiKey,
    isMapsApiLoaded,
    setDetailsErrors,
  ])

  useEffect(() => {
    if (activeSection === "location") {
      return
    }

    if (typeof window === "undefined" || !window.google?.maps) {
      mapInstanceRef.current = null
      markerRef.current = null
      autocompleteRef.current = null
      return
    }

    if (markerRef.current) {
      window.google.maps.event.clearInstanceListeners(markerRef.current)
    }
    if (autocompleteRef.current) {
      window.google.maps.event.clearInstanceListeners(autocompleteRef.current)
    }
    if (mapInstanceRef.current) {
      window.google.maps.event.clearInstanceListeners(mapInstanceRef.current)
    }

    markerRef.current = null
    autocompleteRef.current = null
    mapInstanceRef.current = null
  }, [activeSection])

  const projectTypeOptions = useMemo(() => {
    if (!detailsForm.category) {
      return []
    }
    const options = projectTypeOptionsByCategory[detailsForm.category] ?? []
    return [...options].sort(sortByOrderThenLabel)
  }, [detailsForm.category, projectTypeOptionsByCategory])

  const sortedProjectStyleOptions = useMemo(
    () => [...projectStyleOptions].sort(sortByOrderThenLabel),
    [projectStyleOptions],
  )
  const sortedBuildingTypeOptions = useMemo(
    () => [...buildingTypeOptions].sort(sortByOrderThenLabel),
    [buildingTypeOptions],
  )

  const yearFieldValidation = useMemo(
    () => generateYearErrorMessages(detailsForm, { treatEmptyAsError: false }),
    [detailsForm],
  )

  const descriptionPlainText = useMemo(() => getPlainTextFromHtml(detailsForm.projectDescription), [detailsForm.projectDescription])
  const descriptionPlainTextLength = descriptionPlainText.trim().length
  const descriptionWordCount = useMemo(() => getWordCountFromHtml(detailsForm.projectDescription), [detailsForm.projectDescription])

  const detailsLastSavedLabel = useMemo(() => {
    if (detailsSaving) {
      return tActions("saving")
    }
    if (!detailsLastSavedAt) {
      return "Not saved yet"
    }
    return `Saved ${detailsLastSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
  }, [detailsLastSavedAt, detailsSaving, tActions])

  const descriptionEditor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        bulletList: {
          keepAttributes: false,
          keepMarks: true,
        },
        orderedList: {
          keepAttributes: false,
          keepMarks: true,
        },
      }),
      Underline,
    ],
    content: detailsForm.projectDescription || "",
    editorProps: {
      attributes: {
        spellCheck: "true",
      },
    },
    immediatelyRender: false,
    onUpdate: ({ editor }) => {
      const html = editor.getHTML()
      const normalizedHtml = html === "<p></p>" ? "" : html

      setDetailsForm((prev) => {
        if (prev.projectDescription === normalizedHtml) {
          return prev
        }

        return {
          ...prev,
          projectDescription: normalizedHtml,
        }
      })

      const plainTextLength = editor.getText().trim().length

      if (plainTextLength === 0) {
        setDetailsErrors((prev) => ({ ...prev, projectDescription: tValid("add_description") }))
      } else if (plainTextLength < MIN_DESCRIPTION_LENGTH) {
        setDetailsErrors((prev) => ({
          ...prev,
          projectDescription: tValid("description_too_short", { min: MIN_DESCRIPTION_LENGTH }),
        }))
      } else {
        setDetailsErrors((prev) => {
          if (!prev.projectDescription) {
            return prev
          }
          const next = { ...prev }
          delete next.projectDescription
          return next
        })
      }
    },
  })

  useEffect(() => {
    if (!descriptionEditor) {
      return
    }

    const currentHtml = descriptionEditor.getHTML()
    const normalizedCurrent = currentHtml === "<p></p>" ? "" : currentHtml
    const desiredHtml = detailsForm.projectDescription || ""

    if (normalizedCurrent !== desiredHtml) {
      descriptionEditor.commands.setContent(desiredHtml === "" ? "<p></p>" : desiredHtml, false)
    }
  }, [descriptionEditor, detailsForm.projectDescription])

  const applyDescriptionFormatting = (command: ProjectDetailsDescriptionCommand) => {
    if (!descriptionEditor) {
      return
    }

    const chain = descriptionEditor.chain().focus()

    switch (command) {
      case "bold":
        chain.toggleBold()
        break
      case "italic":
        chain.toggleItalic()
        break
      case "underline":
        chain.toggleUnderline()
        break
      case "bulletList":
        chain.toggleBulletList()
        break
      case "orderedList":
        chain.toggleOrderedList()
        break
      default:
        break
    }

    chain.run()
  }

  const handleGenerateProjectDescription = useCallback(async () => {
    if (!projectId || generatingDesc) return
    setGeneratingDesc(true)
    try {
      const result = await regenerateDescription(projectId)
      if ("description" in result && result.description) {
        setDetailsForm((prev) => ({ ...prev, projectDescription: result.description }))
        if (descEditRef.current) {
          descEditRef.current.textContent = result.description
        }
        setDescCharCount(countWords(result.description))
        if (result.body) setSeoBodyText(result.body)
        toast.success(tToast("description_generated"))
      } else if ("error" in result) {
        toast.error(result.error)
      }
    } catch {
      toast.error(tToast("description_generation_failed"))
    } finally {
      setGeneratingDesc(false)
    }
  }, [projectId, generatingDesc])

  // Auto-generate description on load for projects without a description
  useEffect(() => {
    if (!projectId || autoGenerateDescTriggered.current || generatingDesc) return
    if (detailsForm.projectDescription) return
    if (detailsLoading) return
    autoGenerateDescTriggered.current = true
    handleGenerateProjectDescription()
  }, [projectId, detailsForm.projectDescription, detailsLoading]) // eslint-disable-line react-hooks/exhaustive-deps

  const updateYearFieldErrors = (state: ProjectDetailsFormState, options?: { treatEmptyAsError?: boolean }) => {
    const { errors } = generateYearErrorMessages(state, options)

    setDetailsErrors((prev) => {
      const next = { ...prev }
      delete next.yearBuilt

      return Object.keys(errors).length > 0 ? { ...next, ...errors } : next
    })
  }

  const setFieldError = (field: string, message: string) => {
    setDetailsErrors((prev) => {
      if (prev[field] === message) {
        return prev
      }
      return { ...prev, [field]: message }
    })
  }

  const clearFieldError = (field: string) => {
    setDetailsErrors((prev) => {
      if (!prev[field]) {
        return prev
      }

      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const handleDropdownSelect = (field: ProjectDetailsSelectField, value: string) => {
    setDetailsForm((prev) => {
      if (field === "category") {
        return {
          ...prev,
          category: value,
          projectType: "",
        }
      }

      return {
        ...prev,
        [field]: value,
      }
    })
    setDetailsOpenDropdown(null)
    clearFieldError(field)
  }

  const handleInputChange = (field: ProjectDetailsTextField, value: string) => {
    if (field === "yearBuilt") {
      setDetailsForm((prev) => {
        const next = {
          ...prev,
          [field]: value,
        }

        updateYearFieldErrors(next)
        return next
      })
    } else if (field === "address") {
      setAddressInputValue(value)
      setDetailsForm((prev) => ({
        ...prev,
        address: value,
        latitude: null,
        longitude: null,
        city: "",
        region: "",
      }))
      setLocationData((prev) => ({
        ...prev,
        address: value,
      }))
      clearFieldError(field)
    } else {
      setDetailsForm((prev) => ({
        ...prev,
        [field]: value,
      }))
      clearFieldError(field)
    }
  }

  const handleToggleChange = (value: boolean) => {
    setDetailsForm((prev) => ({
      ...prev,
      shareExactLocation: value,
    }))
    setLocationData((prev) => ({
      ...prev,
      shareExactLocation: value,
    }))
  }

  const handleSaveLocation = useCallback(async () => {
    if (!projectId || !userId || locationSaving) {
      return
    }

    const snapshot = detailsFormRef.current
    if (!snapshot) {
      return
    }

    const locationUpdate = buildLocationUpdate(snapshot)

    if (!locationUpdate.address_formatted) {
      toast.error(tToast("address_required"))
      return
    }

    setLocationSaving(true)

    try {
      const { error: updateError } = await supabase
        .from("projects")
        .update(locationUpdate)
        .eq("id", projectId)
      if (updateError) {
        throw updateError
      }

      const nextAddress = locationUpdate.address_formatted ?? ""
      const nextCity = locationUpdate.address_city ?? ""
      const nextRegion = locationUpdate.address_region ?? ""

      setDetailsForm((prev) => ({
        ...prev,
        address: nextAddress,
        city: nextCity,
        region: nextRegion,
      }))
      setLocationData((prev) => ({
        ...prev,
        address: nextAddress,
      }))
      setDetailsLastSavedAt(new Date())
      toast.success(tToast("location_saved"))
    } catch (error) {
      const message = error instanceof Error ? error.message : tErrors("update_location_failed")
      toast.error(tToast("location_not_saved"), { description: message })
    } finally {
      setLocationSaving(false)
    }
  }, [locationSaving, projectId, supabase, userId])

  const validateDetailsForm = useCallback(() => {
    const errors: Record<string, string> = {}

    if (!detailsForm.category) {
      errors.category = tValid("select_category")
    }
    if (!detailsForm.projectType) {
      errors.projectType = tValid("select_type")
    }
    if (!detailsForm.buildingType) {
      errors.buildingType = tValid("select_building_type")
    }
    if (!detailsForm.projectStyle) {
      errors.projectStyle = tValid("select_style")
    }

    const yearErrors = generateYearErrorMessages(detailsForm, { treatEmptyAsError: true }).errors
    Object.assign(errors, yearErrors)

    const trimmedTitle = detailsForm.projectTitle.trim()
    if (!trimmedTitle) {
      errors.projectTitle = tValid("enter_title")
    } else if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      errors.projectTitle = tValid("title_too_long", { max: MAX_TITLE_LENGTH })
    }

    const descriptionText = descriptionPlainText.trim()
    if (!descriptionText) {
      errors.projectDescription = tValid("add_description")
    } else if (descriptionText.length < MIN_DESCRIPTION_LENGTH) {
      errors.projectDescription = tValid("description_too_short", { min: MIN_DESCRIPTION_LENGTH })
    }

    if (!detailsForm.address.trim()) {
      errors.address = tValid("enter_address")
    }

    setDetailsErrors(errors)
    return Object.keys(errors).length === 0
  }, [descriptionPlainText, detailsForm])

  const handleSaveDetails = useCallback(async () => {
    if (!projectId || !userId || detailsSaving) {
      return
    }

    const snapshot = detailsFormRef.current
    if (!snapshot) {
      return
    }

    const isValid = validateDetailsForm()
    if (!isValid) {
      setDetailsFeedback({ type: "error", message: tErrors("resolve_highlighted") })
      return
    }

    const trimmedTitle = snapshot.projectTitle.trim()
    const { parsedYearBuilt } = generateYearErrorMessages(snapshot, {
      treatEmptyAsError: false,
    })

    const projectUpdatePayload: TablesUpdate<"projects"> = {
      title: trimmedTitle,
      description: snapshot.projectDescription || null,
      project_type: snapshot.projectType || null,
      project_type_category_id: isUuid(snapshot.projectType) ? snapshot.projectType : null,
      building_type: snapshot.buildingType || null,
      project_year: parsedYearBuilt,
      style_preferences: snapshot.projectStyle ? [snapshot.projectStyle] : null,
      ...buildLocationUpdate(snapshot),
    }

    setDetailsSaving(true)
    setDetailsFeedback(null)

    try {
      const { error: updateError } = await supabase
        .from("projects")
        .update(projectUpdatePayload)
        .eq("id", projectId)
      if (updateError) {
        throw updateError
      }

      const categoryRows: { category_id: string; is_primary: boolean }[] = []
      if (snapshot.projectType && isUuid(snapshot.projectType)) {
        categoryRows.push({ category_id: snapshot.projectType, is_primary: true })
      }
      if (snapshot.category && isUuid(snapshot.category)) {
        categoryRows.push({ category_id: snapshot.category, is_primary: false })
      }

      const { error: deleteCategoriesError } = await supabase
        .from("project_categories")
        .delete()
        .eq("project_id", projectId)

      if (deleteCategoriesError) {
        throw deleteCategoriesError
      }

      if (categoryRows.length) {
        const insertPayload = categoryRows.map((row) => ({ ...row, project_id: projectId }))
        const { error: insertCategoriesError } = await supabase.from("project_categories").insert(insertPayload)
        if (insertCategoriesError) {
          throw insertCategoriesError
        }
      }

      setDetailsLastSavedAt(new Date())
      toast.success(tToast("details_saved"))
      setDetailsFeedback(null)
    } catch (error) {
      const message = error instanceof Error ? error.message : tErrors("generic_save")
      setDetailsFeedback({ type: "error", message })
    } finally {
      setDetailsSaving(false)
    }
  }, [detailsSaving, projectId, supabase, userId, validateDetailsForm])
  // Professionals state management
  const [professionalServices, setProfessionalServices] = useState<ProfessionalServiceOption[]>([])
  const [selectedProfessionalServiceIds, setSelectedProfessionalServiceIds] = useState<string[]>([])
  const [professionalInvites, setProfessionalInvites] = useState<Record<string, ProfessionalInviteSummary[]>>({})
  const [projectOwnerInvite, setProjectOwnerInvite] = useState<ProfessionalInviteSummary | null>(null)
  const [professionalsLoading, setProfessionalsLoading] = useState(true)
  const [professionalsError, setProfessionalsError] = useState<string | null>(null)
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false)
  const [serviceSelectionDraft, setServiceSelectionDraft] = useState<string[]>([])
  const [isUpdatingServices, setIsUpdatingServices] = useState(false)
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false)
  const [inviteServiceId, setInviteServiceId] = useState<string | null>(null)
  const [inviteEmail, setInviteEmail] = useState("")
  const [editingInviteId, setEditingInviteId] = useState<string | null>(null)
  
  // Professional discovery state for admin/professional users
  const [professionals, setProfessionals] = useState<ProfessionalOption[]>([])
  const [selectedProfessional, setSelectedProfessional] = useState<ProfessionalOption | null>(null)
  const [userTypes, setUserTypes] = useState<string[]>([])
  const [projectClientId, setProjectClientId] = useState<string | null>(null)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [isInviteMutating, setIsInviteMutating] = useState(false)

  // Inline card editing state
  const [editingInviteField, setEditingInviteField] = useState<{ inviteId: string; field: "service" | "company" | "email" } | null>(null)
  const [companySearchQuery, setCompanySearchQuery] = useState("")
  const [companySearchResults, setCompanySearchResults] = useState<{ id: string; name: string; city: string | null; logo_url: string | null; email: string | null; owner_id: string | null; domain: string | null }[]>([])
  const [isSearchingCompanies, setIsSearchingCompanies] = useState(false)
  const companySearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [ownerCompanyServices, setOwnerCompanyServices] = useState<{ id: string; name: string; parentName?: string | null }[]>([])
  // Map of companyId → services for invited Arco companies (non-owner)
  const [inviteCompanyServices, setInviteCompanyServices] = useState<Record<string, { id: string; name: string; slug?: string | null; parentName?: string | null }[]>>({})
  /** companies.primary_service_id per company — pre-selects the service
   *  on a credit when the company offers several. */
  const [inviteCompanyPrimary, setInviteCompanyPrimary] = useState<Record<string, string | null>>({})
  const [confirmDeleteInviteId, setConfirmDeleteInviteId] = useState<string | null>(null)
  // Touch stand-in for hover: the tapped row is "active" and reveals its
  // trash (desktop reveals it on hover). Cleared by a tap anywhere else.
  const [activeCreditId, setActiveCreditId] = useState<string | null>(null)
  useEffect(() => {
    if (!activeCreditId) return
    const clear = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.(".credits-rows .credit-card-edit")) setActiveCreditId(null)
    }
    document.addEventListener("pointerdown", clear)
    return () => document.removeEventListener("pointerdown", clear)
  }, [activeCreditId])
  // Deep link from the Listings card ("+ Professional toevoegen"): scroll
  // to the credits section once it exists. Runs once per visit.
  const focusedRef = useRef(false)
  useEffect(() => {
    // focusedRef marks COMPLETED alignment, not "started": this effect
    // re-runs when professionalsLoading flips, and its cleanup stops the
    // loop — a "started" guard would block the restart and leave the
    // page parked halfway.
    if (focusSection !== "professionals" || focusedRef.current || professionalsLoading) return
    const el = document.getElementById("professionals")
    if (!el) return
    // The sections above (photos) keep growing as their images land, so a
    // single scroll drifts. Keep re-aligning on layout changes until the
    // page settles or the user takes over the scroll — whichever first.
    // Land exactly where the sub-nav's PROFESSIONALS tab lands
    // (components/project/edit-sub-nav.tsx handleClick).
    const NAV_OFFSET = 120
    const targetY = () => Math.max(0, el.offsetTop - NAV_OFFSET)
    let done = false
    let settled = 0
    let raf = 0
    // Photo data arrives client-side well after readyState "complete"
    // (measured: the section stops moving ~4.5s in), so keep correcting
    // for a minimum window rather than trusting a load signal.
    const MIN_CORRECT_MS = 5000
    const startedAt = performance.now()
    const finish = () => {
      if (done) return
      done = true
      cancelAnimationFrame(raf)
      window.removeEventListener("wheel", finish)
      window.removeEventListener("touchstart", finish)
      window.removeEventListener("keydown", finish)
    }
    // Photos above this section load progressively and keep pushing it
    // down, so a single scroll drifts. Correct toward the goal each frame
    // until the section actually sits at the top and stays there — or
    // until the page can't scroll further, or the user takes over.
    const tick = () => {
      if (done) return
      const want = targetY()
      const offBy = want - window.scrollY
      const atBottom = window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2
      if (Math.abs(offBy) <= 4 || (offBy > 0 && atBottom)) {
        // Only call it done once the page has stopped loading — photos
        // above land late and would otherwise push the section away
        // right after we stopped correcting.
        if (++settled > 20 && performance.now() - startedAt > MIN_CORRECT_MS) {
          focusedRef.current = true
          return finish()
        }
      } else {
        settled = 0
        window.scrollTo({ top: want })
      }
      raf = requestAnimationFrame(tick)
    }
    window.addEventListener("wheel", finish, { passive: true })
    window.addEventListener("touchstart", finish, { passive: true })
    window.addEventListener("keydown", finish)
    raf = requestAnimationFrame(tick)
    const stop = setTimeout(finish, 20000)
    return () => { clearTimeout(stop); finish() }
  }, [focusSection, professionalsLoading])
  const [draftCard, setDraftCard] = useState<{ serviceIds: string[]; serviceName: string; companyName: string; companyLogo: string | null; email: string; companyId?: string | null } | null>(null)

  // 3-tier company lookup state
  type GooglePlaceResult = { placeId: string; name: string; city: string | null }
  const [googleResults, setGoogleResults] = useState<GooglePlaceResult[]>([])
  const [pendingTier23, setPendingTier23] = useState<{
    inviteId: string // card id or "__draft__"
    companyName: string
    googlePlaceId: string | null
    city: string | null
    prefillEmail: string | null
    // Enriched fields from Google Place Details
    website: string | null
    domain: string | null
    phone: string | null
    fullAddress: string | null
    country: string | null
    stateRegion: string | null
    editorialSummary: string | null
    googleTypes: string[] | null
  } | null>(null)
  const [dupWarning, setDupWarning] = useState<{
    existingId: string
    existingName: string
    existingLogo: string | null
    existingProjectCount: number
    pendingInviteId: string
    pendingInput: { name: string; email: string; city?: string | null; googlePlaceId?: string | null }
    matchType: "domain" | "name"
  } | null>(null)
  const googleAutocompleteService = useRef<any>(null)
  const companySearchActive = useRef(false) // true after user types, false on initial focus
  const selectAllOnMount = useRef(false)

  const editableSidebarItems = [
    { id: "photo-tour", name: "Photo tour", icon: ImageIcon },
    { id: "professionals", name: "Professionals", icon: Users },
    { id: "details", name: "Details", icon: FileText },
    { id: "location", name: "Location", icon: MapPin },
  ]

  const sidebarItems = isEditMode ? editableSidebarItems : []

  const getCurrentSectionTitle = () => {
    if (activeSection === "preview") return "Listing preview"
    const currentItem = editableSidebarItems.find(item => item.id === activeSection)
    return currentItem?.name || "Listing preview"
  }

  const handleEditListing = async () => {
    if (!projectId) return

    setIsEditMode(true)
    setActiveSection("photo-tour")
    setShowEditConfirmModal(false)

    try {
      if (!userId) {
        toast.error(tToast("user_not_authenticated"))
        return
      }

      // Only change status to in_progress if it's a published/completed/archived listing
      // Never change back to draft - that's only for projects that haven't been submitted yet
      if (projectStatus && ["published", "completed", "archived"].includes(projectStatus)) {
        const { error } = await supabase
          .from("projects")
          .update({ status: "in_progress" })
          .eq("id", projectId)

        if (error) {
          toast.error(tToast("edit_status_failed"))
          console.error("Error updating project status:", error)
        } else {
          setProjectStatus("in_progress")
          toast.success(tToast("edit_enabled_review"))
        }
      } else {
        toast.success(tToast("edit_enabled"))
      }
    } catch (err) {
      toast.error(tToast("edit_enable_failed"))
      console.error("Error enabling edit mode:", err)
    }
  }

  const [showLowResWarning, setShowLowResWarning] = useState(false)
  const [lowResCount, setLowResCount] = useState(0)

  const handleShowSubmitReview = () => {
    if (!projectId || isSubmittingForReview) return

    // Check for low-resolution photos. Compare the LONG / SHORT side
    // rather than width / height so portrait images aren't flagged
    // just because their "width" is the short side — a 1067×1600
    // portrait has the same pixel count (and rendered sharpness) as a
    // 1600×1067 landscape and should pass the same threshold.
    const lowResPhotos = uploadedPhotos.filter((p) => {
      if (p.width == null || p.height == null) return false
      const longSide = Math.max(p.width, p.height)
      const shortSide = Math.min(p.width, p.height)
      return longSide < 1600 || shortSide < 800
    })
    if (lowResPhotos.length > 0) {
      setLowResCount(lowResPhotos.length)
      setShowLowResWarning(true)
      return
    }

    setHighlightMissingFields(false)
    setShowSubmitReviewPopup(true)
  }

  const handleSubmitForReview = async () => {
    if (!projectId || isSubmittingForReview) return

    try {
      if (!userId) {
        toast.error(tToast("user_not_authenticated"))
        return
      }

      setIsSubmittingForReview(true)
      setShowSubmitReviewPopup(false)

      // Een admin dient niet in maar zet live, zonder de "je project staat
      // live"-mail: de eigenaar heeft dit concept niet zelf ingediend
      // (geïmporteerd via de inventarisatie of door de admin gemaakt).
      if (adminPublishes) {
        const result = await setProjectStatusAction({ projectId, status: "published", skipOwnerEmail: true })
        if (result && "error" in result) {
          toast.error(typeof result.error === "string" ? result.error : tToast("submit_failed"))
          return
        }
        setProjectStatus("published")
        setCurrentStatusValue("live_on_page")
        setSelectedStatus("live_on_page")
        setIsEditMode(false)
        setShowStatusModal(false)
        trackProjectPublished(projectId, detailsForm.projectTitle || t("untitled_project"))
        toast.success(tToast("project_published"))
        return
      }

      // Check if the project's owning company has auto-approve enabled
      let autoApprove = false
      const { data: ppData } = await supabase
        .from("project_professionals")
        .select("company_id")
        .eq("project_id", projectId)
        .eq("is_project_owner", true)
        .maybeSingle()

      if (ppData?.company_id) {
        const { data: companyData } = await supabase
          .from("companies")
          .select("auto_approve_projects")
          .eq("id", ppData.company_id)
          .maybeSingle()
        autoApprove = Boolean((companyData as any)?.auto_approve_projects)
      }

      const newStatus = autoApprove ? "published" : "in_progress"

      const { error } = await supabase
        .from("projects")
        // Auto-approve publishes but never stars: is_featured is a curated
        // quality tier (AI featured decision at import, admin-overridable),
        // not an approval side effect.
        // The old reason goes with the resubmission. Leaving it would
        // keep a rejected verdict attached to a project that is under
        // review again — and if it is approved next time, the note
        // would still be sitting there for the owner to find.
        .update({ status: newStatus, rejection_reason: null })
        .eq("id", projectId)

      if (error) {
        toast.error(tToast("submit_failed"))
        console.error("Error submitting for review:", error)
      } else {
        // Update project_professionals status
        const ppStatus = autoApprove ? "live_on_page" : "listed"
        await supabase
          .from("project_professionals")
          .update({ status: ppStatus })
          .eq("project_id", projectId)
          .eq("is_project_owner", true)

        setProjectStatus(newStatus)
        if (autoApprove) {
          setCurrentStatusValue("live_on_page")
          setSelectedStatus("live_on_page")
        }
        setIsEditMode(false)
        setShowStatusModal(false)
        if (autoApprove && projectId) {
          trackProjectPublished(projectId, detailsForm.projectTitle || t("untitled_project"))
          // Invites credited while this project was a draft were held by
          // the dispatcher — fire them now that it's published.
          import("@/app/dashboard/edit/actions").then(({ dispatchPendingInvitesAction }) =>
            dispatchPendingInvitesAction(projectId),
          ).catch(() => {})
        }
        toast.success(autoApprove ? tToast("project_published") : tToast("submitted_for_review"))
      }
    } catch (err) {
      toast.error(tToast("submit_failed"))
      console.error("Error submitting for review:", err)
    } finally {
      setIsSubmittingForReview(false)
    }
  }

  const statusOptions = ownerStatusOptions

  const statusOptionByValue = useMemo(
    () => new Map(statusOptions.map((option) => [option.value, option])),
    [statusOptions],
  )

  // For draft/in_progress/rejected, show project-level status; otherwise show PP status
  const useProjectLevelStatus = projectStatus && ["draft", "in_progress", "rejected"].includes(projectStatus)

  const currentStatusLabel = useMemo(() => {
    if (useProjectLevelStatus && projectStatus) {
      return tStatus(`labels.${projectStatus}`)
    }
    if (currentStatusValue && statusOptionByValue.has(currentStatusValue)) {
      return statusOptionByValue.get(currentStatusValue)!.label
    }
    if (currentStatusValue) {
      return tStatus(`labels.${currentStatusValue === "rejected" ? "contributor_rejected" : currentStatusValue}`)
    }
    if (projectStatus) {
      return tStatus(`labels.${projectStatus}`)
    }
    return t("status_set_status")
  }, [currentStatusValue, projectStatus, statusOptionByValue, useProjectLevelStatus, t, tStatus])

  const statusIndicatorClass = useMemo(() => {
    if (useProjectLevelStatus && projectStatus) {
      return PROJECT_STATUS_DOT_CLASS[projectStatus]
    }
    if (currentStatusValue && statusOptionByValue.has(currentStatusValue)) {
      return statusOptionByValue.get(currentStatusValue)!.colorClass
    }
    if (currentStatusValue) {
      return CONTRIBUTOR_STATUS_DOT_CLASS[currentStatusValue] ?? "bg-muted-foreground"
    }
    if (projectStatus) {
      return PROJECT_STATUS_DOT_CLASS[projectStatus]
    }
    return "bg-muted-foreground"
  }, [currentStatusValue, projectStatus, statusOptionByValue, useProjectLevelStatus])

  const loadProfessionalServiceOptions = useCallback(async () => {
    const { data: childRows, error: childError } = await supabase
      .from("categories")
      .select("id, name, slug, parent_id, sort_order")
      .eq("is_active", true)
      .not("parent_id", "is", null)
      // Photography is credited from the detail bar, never from here.
      .neq("slug", PHOTOGRAPHER_SERVICE_SLUG)
      .order("sort_order", { ascending: true, nullsFirst: false })
      .order("name", { ascending: true })

    if (childError) {
      throw childError
    }

    const children: CategoriesRow[] = childRows ?? []
    if (children.length === 0) {
      return [] as ProfessionalServiceOption[]
    }

    const childIds = children.map((row) => row.id)
    const parentIds = Array.from(
      new Set(children.map((row) => row.parent_id).filter((value): value is string => Boolean(value))),
    )

    const [parentResult, attributeResult] = await Promise.all([
      parentIds.length
        ? supabase
            .from("categories")
            .select("id, name, sort_order")
            .in("id", parentIds)
        : Promise.resolve<{ data: CategoriesRow[]; error: null }>({ data: [], error: null }),
      childIds.length
        ? supabase
            .from("project_category_attributes")
            .select("category_id")
            .in("category_id", childIds)
        : Promise.resolve<{ data: ProjectCategoryAttributeRow[]; error: null }>({ data: [], error: null }),
    ])

    if (parentResult.error) {
      throw parentResult.error
    }

    if (attributeResult.error) {
      throw attributeResult.error
    }

    const parentMap = new Map<string, { name: string | null; sortOrder: number | null }>()
    ;(parentResult.data ?? []).forEach((row) => {
      parentMap.set(row.id, { name: row.name, sortOrder: row.sort_order ?? null })
    })

    const excludedIds = new Set((attributeResult.data ?? []).map((row) => row.category_id))

    return children
      .filter((row) => !excludedIds.has(row.id))
      .map<ProfessionalServiceOption>((row) => {
        const parentMeta = row.parent_id ? parentMap.get(row.parent_id) : null
        return {
          id: row.id,
          name: row.name,
          slug: row.slug ?? null,
          parentName: parentMeta?.name ?? null,
          parentSortOrder: parentMeta?.sortOrder ?? null,
          sortOrder: row.sort_order ?? null,
        }
      })
      .sort((a, b) => {
        const parentOrderA = a.parentSortOrder ?? 0
        const parentOrderB = b.parentSortOrder ?? 0
        if (parentOrderA !== parentOrderB) {
          return parentOrderA - parentOrderB
        }
        if (a.parentName && b.parentName && a.parentName !== b.parentName) {
          return a.parentName.localeCompare(b.parentName)
        }
        const orderA = a.sortOrder ?? 0
        const orderB = b.sortOrder ?? 0
        if (orderA !== orderB) {
          return orderA - orderB
        }
        return a.name.localeCompare(b.name)
      })
  }, [supabase])

  const fetchProfessionalSectionData = useCallback(async (): Promise<ProfessionalSectionData | null> => {
    if (!projectId || !hasProjectAccess) {
      return null
    }

    let serviceLoadError: string | null = null
    let serviceOptions: ProfessionalServiceOption[] = []

    try {
      serviceOptions = await loadProfessionalServiceOptions()
    } catch (error) {
      serviceLoadError =
        error instanceof Error ? error.message : tErrors("load_services_failed")
      serviceOptions = []
    }

    const { data: selectionRows, error: selectionError } = await supabase
      .from("project_professional_services")
      .select("service_category_id")
      .eq("project_id", projectId)

    if (selectionError) {
      throw selectionError
    }

    const selectedIds = (selectionRows ?? [])
      .map((row) => row.service_category_id)
      .filter((value): value is string => Boolean(value))

    const { data: inviteRows, error: invitesError } = await supabase
      .from("project_professionals")
      .select(
        "id, invited_email, invited_service_category_ids, status, is_project_owner, invited_at, responded_at, professional_id, company_id",
      )
      .eq("project_id", projectId)
      .order("is_project_owner", { ascending: false })
      .order("invited_at", { ascending: true, nullsFirst: false })

    if (invitesError) {
      throw invitesError
    }

    // mv_professional_summary.id is now company.id, so the lookup is by
    // company_id rather than the legacy professional_id.
    const companyIds = Array.from(
      new Set(
        (inviteRows ?? [])
          .map((row) => (row as any).company_id)
          .filter((value): value is string => Boolean(value)),
      ),
    )

    let professionalMap = new Map<string, ProfessionalSummaryRow>()
    if (companyIds.length) {
      const { data: professionals, error: professionalError } = await supabase
        .from("mv_professional_summary")
        .select("id, company_id, company_name, company_logo, primary_specialty")
        .in("id", companyIds)

      if (professionalError) {
        throw professionalError
      }

      professionalMap = new Map(
        (professionals ?? [])
          .filter((row): row is ProfessionalSummaryRow & { id: string } => Boolean(row?.id))
          .map((row) => [row.id!, row]),
      )
    }

    const allCompanyIds = companyIds

    // Direct company lookup for every credited company, used whenever
    // the summary view has no row. The view only carries companies with
    // status listed / unlisted / prospected, so a freshly claimed
    // company (status 'owned' — exactly the state it is in while its
    // first project sits in review) is missing from it. Fetching only
    // the professional_id-less invites left the owner's own row
    // nameless, which rendered as the "Jouw bedrijf" placeholder.
    let companyMap = new Map<string, { name: string; logo_url: string | null }>()
    if (allCompanyIds.length) {
      const { data: companies } = await supabase
        .from("companies")
        .select("id, name, logo_url")
        .in("id", allCompanyIds)
      if (companies) {
        companyMap = new Map(companies.map(c => [c.id, { name: c.name, logo_url: c.logo_url }]))
      }
    }

    // Fetch project counts and company status for all companies
    let companyProjectCounts = new Map<string, number>()
    let companyStatusMap = new Map<string, string>()
    let companyAudienceMap = new Map<string, string>()
    const companyOwnerMap = new Map<string, { firstName: string | null; fullName: string | null; email: string | null }>()
    if (allCompanyIds.length) {
      const [{ data: projectCounts }, { data: companyStatuses }] = await Promise.all([
        supabase
          .from("project_professionals")
          .select("company_id, project_id, projects!inner(status)")
          .in("company_id", allCompanyIds)
          .eq("projects.status" as any, "published"),
        supabase
          .from("companies")
          .select("id, status, audience, owner_id")
          .in("id", allCompanyIds),
      ])
      // Count unique published projects per company
      const countSets = new Map<string, Set<string>>()
      projectCounts?.forEach((row: any) => {
        if (row.company_id && row.project_id) {
          if (!countSets.has(row.company_id)) countSets.set(row.company_id, new Set())
          countSets.get(row.company_id)!.add(row.project_id)
        }
      })
      countSets.forEach((projects, companyId) => companyProjectCounts.set(companyId, projects.size))
      const ownerIdByCompany = new Map<string, string>()
      companyStatuses?.forEach((c: any) => {
        companyStatusMap.set(c.id, c.status)
        if (c.audience) companyAudienceMap.set(c.id, c.audience)
        if (c.owner_id) ownerIdByCompany.set(c.id, c.owner_id)
      })
      // Claimed companies: resolve who holds the account, so the contact
      // column can name a person instead of a guessed inbox.
      if (ownerIdByCompany.size > 0) {
        const { data: ownerProfiles } = await supabase
          .from("profiles")
          .select("id, first_name, last_name")
          .in("id", Array.from(new Set(ownerIdByCompany.values())))
        const byId = new Map((ownerProfiles ?? []).map((p: any) => [p.id, p]))
        ownerIdByCompany.forEach((ownerId, companyId) => {
          const prof: any = byId.get(ownerId)
          const full = prof ? [prof.first_name, prof.last_name].filter(Boolean).join(" ").trim() || null : null
          companyOwnerMap.set(companyId, { firstName: prof?.first_name ?? null, fullName: full, email: null })
        })
      }
    }

    const invitesByService: Record<string, ProfessionalInviteSummary[]> = {}
    let ownerInvite: ProfessionalInviteSummary | null = null

    ;(inviteRows ?? []).forEach((row) => {
      const companyId = (row as any).company_id ?? null
      // professionalMap is now keyed by companies.id (since mv_professional_summary.id
      // was switched from professionals.id to companies.id in migration 174).
      const professionalData = companyId ? professionalMap.get(companyId) : null
      // Photographers (audience='pro' companies) are credited via the
      // dedicated spec-bar cell, not the Credited professionals section —
      // skip them here so they don't double up.
      if (companyId && companyAudienceMap.get(companyId) === "pro") return
      const companyDirect = companyId && !professionalData ? companyMap.get(companyId) : null
      const isListed = row.professional_id ? true : (companyId ? companyStatusMap.get(companyId) === "listed" : false)
      const serviceIds = (row.invited_service_category_ids as string[] | null) ?? []
      const summary: ProfessionalInviteSummary = {
        id: row.id,
        serviceIds,
        email: row.invited_email,
        status: row.status,
        isOwner: row.is_project_owner,
        invitedAt: row.invited_at,
        respondedAt: row.responded_at,
        professionalId: row.professional_id,
        companyId,
        companyName: professionalData?.company_name ?? companyDirect?.name ?? null,
        companyLogo: professionalData?.company_logo ?? companyDirect?.logo_url ?? null,
        primaryService: professionalData?.primary_specialty ?? null,
        projectsCount: companyId ? (companyProjectCounts.get(companyId) ?? 0) : 0,
        isListedCompany: isListed,
        ownerFirstName: companyId ? companyOwnerMap.get(companyId)?.firstName ?? null : null,
        ownerFullName: companyId ? companyOwnerMap.get(companyId)?.fullName ?? null : null,
        ownerEmail: companyId ? companyOwnerMap.get(companyId)?.email ?? null : null,
      }

      if (summary.isOwner) {
        ownerInvite = summary
      }

      // Fan out: add invite to each service bucket it belongs to
      if (serviceIds.length > 0) {
        for (const sid of serviceIds) {
          if (!invitesByService[sid]) invitesByService[sid] = []
          invitesByService[sid].push(summary)
        }
      } else {
        if (!invitesByService["__unassigned__"]) invitesByService["__unassigned__"] = []
        invitesByService["__unassigned__"].push(summary)
      }
    })

    Object.values(invitesByService).forEach((list) => {
      list.sort((a, b) => new Date(a.invitedAt).getTime() - new Date(b.invitedAt).getTime())
    })

    const optionMap = new Map(serviceOptions.map((option) => [option.id, option]))
    const additionalOptions: ProfessionalServiceOption[] = []

    selectedIds.forEach((serviceId) => {
      if (!optionMap.has(serviceId)) {
        additionalOptions.push({
          id: serviceId,
          name: serviceId,
          slug: null,
          parentName: null,
          parentSortOrder: null,
          sortOrder: null,
        })
      }
    })

    const combinedServices = [...serviceOptions, ...additionalOptions]

    return {
      services: combinedServices,
      selectedIds,
      invitesByService,
      ownerInvite,
      serviceLoadError,
    }
  }, [hasProjectAccess, loadProfessionalServiceOptions, projectId, supabase])

  const applyProfessionalSectionData = useCallback((data: ProfessionalSectionData) => {
    setProfessionalServices(data.services)
    setSelectedProfessionalServiceIds(data.selectedIds)
    setProfessionalInvites(data.invitesByService)
    setProjectOwnerInvite(data.ownerInvite)
    if (data.serviceLoadError) {
      setProfessionalsError(data.serviceLoadError)
    } else {
      setProfessionalsError(null)
    }
  }, [])

  const refreshProfessionalSection = useCallback(async () => {
    const result = await fetchProfessionalSectionData()
    if (result) {
      applyProfessionalSectionData(result)
    }
    return result
  }, [applyProfessionalSectionData, fetchProfessionalSectionData])

  const loadAvailableProfessionals = useCallback(async (userTypes: string[], userId: string) => {
    const { data, error } = await getAvailableProfessionalsAction(userTypes, userId)
    
    if (error) {
      console.error("Failed to load available professionals:", error)
      return
    }

    if (data) {
      setProfessionals(data)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    const loadProfessionals = async () => {
      if (!projectId || !hasProjectAccess) {
        setProfessionalServices([])
        setSelectedProfessionalServiceIds([])
        setProfessionalInvites({})
        setProjectOwnerInvite(null)
        setProfessionalsLoading(false)
        return
      }

      setProfessionalsLoading(true)
      setProfessionalsError(null)

      try {
        // Load user profile and available professionals
        const { data: authData } = await supabase.auth.getUser()
        if (authData?.user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("user_types")
            .eq("id", authData.user.id)
            .maybeSingle()
          
          const userTypesArray = profile?.user_types || []
          setUserTypes(userTypesArray)
          
          // Load available professionals for dropdown
          await loadAvailableProfessionals(userTypesArray, authData.user.id)
          
          // Load project data to get client_id
          const { data: projectData } = await supabase
            .from("projects")
            .select("client_id")
            .eq("id", projectId)
            .maybeSingle()
          
          if (projectData) {
            setProjectClientId(projectData.client_id)
          }
        }
        
        const result = await fetchProfessionalSectionData()
        if (!cancelled && result) {
          applyProfessionalSectionData(result)
        }
      } catch (error) {
        if (!cancelled) {
          const message =
            error instanceof Error ? error.message : tErrors("load_professionals_failed")
          setProfessionalsError(message)
        }
      } finally {
        if (!cancelled) {
          setProfessionalsLoading(false)
        }
      }
    }

    void loadProfessionals()

    return () => {
      cancelled = true
    }
  }, [applyProfessionalSectionData, fetchProfessionalSectionData, hasProjectAccess, loadAvailableProfessionals, projectId, supabase])

  // Fetch owner company's selected services for the owner card service dropdown
  useEffect(() => {
    if (!projectOwnerInvite?.companyId) { setOwnerCompanyServices([]); return }
    let cancelled = false
    ;(async () => {
      const { data } = await supabase
        .from("companies")
        .select("services_offered")
        .eq("id", projectOwnerInvite.companyId!)
        .maybeSingle()
      if (cancelled || !data?.services_offered?.length) return
      const { data: cats } = await supabase
        .from("categories")
        .select("id, name, parent_id")
        .in("id", data.services_offered)
      if (cancelled || !cats) return
      // Resolve parent names for grouping
      const parentIds = [...new Set(cats.map(c => c.parent_id).filter(Boolean))] as string[]
      const parentMap = new Map<string, string>()
      if (parentIds.length > 0) {
        const { data: parents } = await supabase.from("categories").select("id, name").in("id", parentIds)
        if (parents) parents.forEach(p => parentMap.set(p.id, p.name))
      }
      if (!cancelled) {
        setOwnerCompanyServices(cats.map(c => ({ id: c.id, name: c.name, parentName: c.parent_id ? parentMap.get(c.parent_id) ?? null : null })))
      }
    })()
    return () => { cancelled = true }
  }, [projectOwnerInvite?.companyId, supabase])

  // Scraped/prefilled full email (tier-2/3 flow) → dialog email prefix,
  // unless the admin already typed one.
  useEffect(() => {
    const pe = pendingTier23?.prefillEmail
    if (pe && !pe.startsWith("@") && !dialogEmailPrefix.trim()) {
      setDialogEmailPrefix(pe.split("@")[0])
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTier23?.prefillEmail])

  // Fetch services for an Arco company and cache in inviteCompanyServices
  const loadCompanyServices = useCallback(async (companyId: string) => {
    const { data } = await supabase
      .from("companies")
      .select("services_offered, primary_service_id")
      .eq("id", companyId)
      .maybeSingle()
    const primaryId = (data as { primary_service_id?: string | null } | null)?.primary_service_id ?? null
    // Fall back to the primary service when a company lists none —
    // otherwise its service dropdown would come up empty.
    const serviceIds = data?.services_offered?.length
      ? data.services_offered
      : primaryId ? [primaryId] : []
    if (serviceIds.length === 0) return
    setInviteCompanyPrimary(prev => ({ ...prev, [companyId]: primaryId }))
    const { data: cats } = await supabase
      .from("categories")
      .select("id, name, slug, parent_id")
      .in("id", serviceIds)
    if (!cats) return
    // Resolve parent names for grouping
    const parentIds = [...new Set(cats.map(c => c.parent_id).filter(Boolean))] as string[]
    const parentMap = new Map<string, string>()
    if (parentIds.length > 0) {
      const { data: parents } = await supabase.from("categories").select("id, name").in("id", parentIds)
      if (parents) parents.forEach(p => parentMap.set(p.id, p.name))
    }
    // A photographer company offers exactly the one service this
    // section may not hand out; without the filter its card came up with
    // Fotograaf preselected.
    setInviteCompanyServices(prev => ({
      ...prev,
      [companyId]: cats
        .filter(c => (c as any).slug !== PHOTOGRAPHER_SERVICE_SLUG)
        .map(c => ({ id: c.id, name: c.name, slug: (c as any).slug ?? null, parentName: c.parent_id ? parentMap.get(c.parent_id) ?? null : null })),
    }))
  }, [supabase])

  // The taxonomy itself, fetched when the dialog opens if the page has
  // not loaded it yet. Without this the picker rendered an empty block
  // until some other state change happened to re-render it — which in
  // practice was the email lookup finishing, so a company whose address
  // could not be found showed no services at all.
  useEffect(() => {
    if (!draftCard || professionalServices.length > 0) return
    let cancelled = false
    loadProfessionalServiceOptions()
      .then((options) => { if (!cancelled && options.length) setProfessionalServices(options) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [draftCard, professionalServices.length, loadProfessionalServiceOptions])

  // The staged company's own services, fetched the moment a company is
  // staged rather than only on the search path. Opening the dialog on an
  // existing credit, or landing here after a Google company became an
  // Arco one, left the picker showing the whole taxonomy while the email
  // was still being looked up — the reader waits on a list we could
  // already have narrowed.
  useEffect(() => {
    const companyId = draftCard?.companyId
    if (!companyId || inviteCompanyServices[companyId]?.length) return
    void loadCompanyServices(companyId)
  }, [draftCard?.companyId, inviteCompanyServices, loadCompanyServices])

  // Pre-select the credit's service so the publisher rarely opens the
  // dropdown: a company offering one service uses it; a company already
  // on the platform that offers several uses its primary service.
  // Always changeable — this only fires while nothing is selected yet,
  // so a deliberate choice or deselection is never overwritten.
  useEffect(() => {
    if (!draftCard?.companyId || draftCard.serviceIds.length > 0) return
    const services = inviteCompanyServices[draftCard.companyId]
    if (!services?.length) return
    const primaryId = inviteCompanyPrimary[draftCard.companyId] ?? null
    const pick = services.length === 1
      ? services[0]
      : (primaryId ? services.find(sv => sv.id === primaryId) ?? null : null)
    if (!pick) return
    const displayName = translateProfessionalService((pick as any).slug ?? pick.name, locale) ?? pick.name
    setDraftCard(d => {
      if (!d || d.companyId !== draftCard.companyId || d.serviceIds.length > 0) return d
      return { ...d, serviceIds: [pick.id], serviceName: displayName }
    })
  }, [draftCard?.companyId, inviteCompanyServices, inviteCompanyPrimary]) // eslint-disable-line react-hooks/exhaustive-deps

  // Load services for all companies on non-owner invite cards
  useEffect(() => {
    const allInvites = Object.values(professionalInvites).flat()
    if (allInvites.length === 0) return
    const companyIds = allInvites
      .filter(inv => !inv.isOwner && inv.companyId)
      .map(inv => inv.companyId!)
    const unique = [...new Set(companyIds)]
    for (const cid of unique) {
      if (!inviteCompanyServices[cid]) {
        void loadCompanyServices(cid)
      }
    }
  }, [professionalInvites, loadCompanyServices]) // eslint-disable-line react-hooks/exhaustive-deps

  const openServiceModal = () => {
    setServiceSelectionDraft(selectedProfessionalServiceIds)
    setIsServiceModalOpen(true)
  }

  const handleServiceModalOpenChange = (open: boolean) => {
    setIsServiceModalOpen(open)
    if (open) {
      setServiceSelectionDraft(selectedProfessionalServiceIds)
    } else {
      setServiceSelectionDraft([])
    }
  }

  const toggleServiceInDraft = (serviceId: string) => {
    setServiceSelectionDraft((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId],
    )
  }

  const handleSaveServiceSelection = async () => {
    if (!projectId || isUpdatingServices) {
      return
    }

    const nextSelection = Array.from(new Set(serviceSelectionDraft))
    const added = nextSelection.filter((id) => !selectedProfessionalServiceIds.includes(id))
    const removed = selectedProfessionalServiceIds.filter((id) => !nextSelection.includes(id))

    if (added.length === 0 && removed.length === 0) {
      setIsServiceModalOpen(false)
      return
    }

    setIsUpdatingServices(true)
    setProfessionalsError(null)

    try {
      if (added.length) {
        const rows = added.map((serviceId) => ({
          project_id: projectId,
          service_category_id: serviceId,
        }))
        const { error: insertError } = await supabase.from("project_professional_services").insert(rows)
        if (insertError) {
          throw insertError
        }
      }

      if (removed.length) {
        const deleteQuery = supabase.from("project_professional_services").delete().eq("project_id", projectId)
        const { error: deleteError } =
          removed.length === 1
            ? await deleteQuery.eq("service_category_id", removed[0]!)
            : await deleteQuery.in("service_category_id", removed)
        if (deleteError) {
          throw deleteError
        }

        setProfessionalInvites((prev) => {
          const next = { ...prev }
          removed.forEach((serviceId) => {
            delete next[serviceId]
          })
          return next
        })
      }

      setSelectedProfessionalServiceIds(nextSelection)
      setIsServiceModalOpen(false)
      setServiceSelectionDraft([])
      await refreshProfessionalSection()
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : tErrors("update_services_failed")
      setProfessionalsError(message)
  } finally {
    setIsUpdatingServices(false)
  }
}

  const handlePreviewListing = useCallback(() => {
    if (!projectSlug) {
      toast.error(tPreview("unavailable_title"), {
        description: tPreview("unavailable_description"),
      })
      return
    }

    const basePath = `/projects/${projectSlug}`
    const isInReview = projectStatus === "in_progress"
    const isDraft = projectStatus === "draft"
    const targetUrl = isInReview || isDraft ? `${basePath}?preview=1` : basePath

    window.open(targetUrl, "_blank", "noopener,noreferrer")
  }, [projectSlug, projectStatus])

  const handleRemoveService = async (serviceId: string) => {
    if (!projectId || isUpdatingServices) {
      return
    }

    setIsUpdatingServices(true)
    setProfessionalsError(null)

    try {
      // Remove the service selection
      const { error } = await supabase
        .from("project_professional_services")
        .delete()
        .eq("project_id", projectId)
        .eq("service_category_id", serviceId)

      if (error) {
        throw error
      }

      // For each invite that has this service, remove it from their array
      const affectedInvites = professionalInvites[serviceId] ?? []
      for (const inv of affectedInvites) {
        const newServiceIds = inv.serviceIds.filter(sid => sid !== serviceId)
        if (newServiceIds.length === 0) {
          // No services left — delete the row entirely
          await supabase.from("project_professionals").delete().eq("id", inv.id)
        } else {
          await supabase.from("project_professionals").update({ invited_service_category_ids: newServiceIds } as any).eq("id", inv.id)
        }
      }

      setSelectedProfessionalServiceIds((prev) => prev.filter((id) => id !== serviceId))
      setProfessionalInvites((prev) => {
        const next = { ...prev }
        delete next[serviceId]
        return next
      })
      await refreshProfessionalSection()
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : tErrors("remove_service_failed")
      setProfessionalsError(message)
    } finally {
      setIsUpdatingServices(false)
    }
  }

  const handleInviteDialogChange = (open: boolean) => {
    if (!open) {
      closeInviteModal()
    } else {
      setInviteDialogOpen(true)
    }
  }

  const openInviteModal = (serviceId: string, invite?: ProfessionalInviteSummary) => {
    if (!isUuid(serviceId)) {
      setInviteError(tErrors("select_taxonomy_service"))
      return
    }

    if (!invite) {
      const existingInvites = professionalInvites[serviceId] ?? []
      if (existingInvites.length >= 1) {
        setInviteError(tErrors("one_per_service"))
        return
      }
    }

    setInviteServiceId(serviceId)
    setInviteEmail(invite?.email ?? "")
    setEditingInviteId(invite?.id ?? null)
    setInviteError(null)
    setInviteDialogOpen(true)
  }

  const closeInviteModal = () => {
    setInviteDialogOpen(false)
    setInviteServiceId(null)
    setInviteEmail("")
    setEditingInviteId(null)
    setInviteError(null)
    setSelectedProfessional(null)
  }

  // Helper: check if a company/email is already credited on this project (including owner)
  // Send invite email with 5-second undo window (only for published projects)
  const sendInviteWithUndo = (email: string, companyName?: string) => {
    const isPublished = projectStatus === "published" || projectStatus === "completed"
    if (!isPublished || !projectId) {
      toast.success(tToast("professional_added"), { description: tToast("professional_added_pending") })
      return
    }
    if (projectId) {
      trackProfessionalInvited(projectId, email)
    }
    const inviterName = projectOwnerInvite?.companyName ?? t("the_project_owner")
    const projectTitle = detailsForm.projectTitle || t("untitled_project")
    let cancelled = false
    const timer = setTimeout(() => {
      if (!cancelled) {
        sendInviteEmailAction({ email, projectId, inviterName, projectTitle }).catch(() => {})
      }
    }, 5000)
    toast.success(tToast("invite_will_be_sent", { target: companyName || email }), {
      duration: 5000,
      action: {
        label: tToast("invite_undo"),
        onClick: () => { cancelled = true; clearTimeout(timer); toast.info(tToast("invite_cancelled")) },
      },
    })
  }

  const findExistingInviteByCompany = (companyId?: string | null, email?: string | null): ProfessionalInviteSummary | undefined => {
    const allInvites = Object.values(professionalInvites).flat()
    // Also check the owner
    if (projectOwnerInvite) allInvites.push(projectOwnerInvite)
    // Deduplicate by id
    const seen = new Set<string>()
    return allInvites.find(inv => {
      if (seen.has(inv.id)) return false
      seen.add(inv.id)
      return (companyId && inv.companyId === companyId) || (email && inv.email === email)
    })
  }

  /**
   * What stands between this company and a place on the project.
   *
   * A company that left is not a duplicate — it is a lapsed credit, and
   * the leave dialog promises the owner can invite it back. It could
   * not: the row stays behind as `removed`, every add path read it as
   * "already credited", and one row per company is now a database rule
   * so an insert beside it would fail too. The row makes way here, at
   * the moment someone is deliberately inviting that company again.
   */
  type CreditCheck =
    | { state: "free" }
    | { state: "owner" | "credited"; existing: ProfessionalInviteSummary }

  const resolveExistingCredit = async (
    companyId?: string | null,
    email?: string | null,
    ignoreInviteId?: string,
  ): Promise<CreditCheck> => {
    const existing = findExistingInviteByCompany(companyId, email)
    if (!existing || (ignoreInviteId && existing.id === ignoreInviteId)) return { state: "free" }
    if (existing.isOwner) return { state: "owner", existing }
    if (existing.status !== "removed") return { state: "credited", existing }

    const { error } = await supabase.from("project_professionals").delete().eq("id", existing.id)
    if (error) return { state: "credited", existing }
    return { state: "free" }
  }

  const handleProfessionalDirectSelect = async (professional: ProfessionalOption, serviceId: string) => {
    if (!projectId || isInviteMutating) {
      return
    }

    // Check if this company already has a row on this project (including owner)
    const credit = await resolveExistingCredit(professional.company_id, professional.email)
    if (credit.state !== "free") {
      if (credit.state === "owner") {
        setInviteError(tErrors("owner_already_credited"))
        return
      }
      // Already on the project for some other trade: this becomes one
      // more service on the row it has, never a second row.
      const existingInvite = credit.existing
      if (existingInvite.serviceIds.includes(serviceId)) {
        setInviteError(tErrors("company_already_credited_for_service"))
        return
      }
      setIsInviteMutating(true)
      try {
        const newServiceIds = [...existingInvite.serviceIds, serviceId]
        const { error } = await supabase
          .from("project_professionals")
          .update({ invited_service_category_ids: newServiceIds } as any)
          .eq("id", existingInvite.id)
        if (error) throw error
        await refreshProfessionalSection()
      } catch (error) {
        setInviteError(error instanceof Error ? error.message : tErrors("add_service_failed"))
      } finally {
        setIsInviteMutating(false)
      }
      return
    }

    const existingInvites = professionalInvites[serviceId] ?? []
    if (existingInvites.length >= 1) {
      setInviteError(tErrors("one_per_service"))
      return
    }

    setInviteError(null)
    setIsInviteMutating(true)

    try {
      const isProjectOwner = projectClientId === professional.user_id

      const inviteData: InviteData = {
        project_id: projectId,
        invited_service_category_ids: [serviceId],
        invited_email: professional.email,
        professional_id: professional.id,
        company_id: professional.company_id,
        is_project_owner: isProjectOwner,
      }

      const { data, error } = await createInvite(supabase, inviteData)

      if (error || !data) {
        throw error ?? new Error(tErrors("professional_could_not_be_added"))
      }

      await refreshProfessionalSection()
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : tErrors("add_professional_failed"))
    } finally {
      setIsInviteMutating(false)
    }
  }

  const handleInviteSubmit = async () => {
    if (!projectId || !inviteServiceId || isInviteMutating) {
      return
    }

    if (!editingInviteId) {
      const existingInvites = professionalInvites[inviteServiceId] ?? []
      if (existingInvites.length >= 1) {
        setInviteError(tErrors("one_per_service"))
        return
      }
    }

    const email = selectedProfessional ? selectedProfessional.email : inviteEmail.trim()

    if (!selectedProfessional) {
      if (!EMAIL_REGEX.test(email)) {
        setInviteError(tErrors("valid_company_email"))
        return
      }

      const domain = getDomain(email)
      if (domain && BLOCKED_EMAIL_DOMAINS.includes(domain)) {
        setInviteError(tErrors("personal_domains_blocked"))
        return
      }
    }

    setInviteError(null)
    setIsInviteMutating(true)

    try {
      if (editingInviteId) {
        const updateData: any = { invited_email: email }
        if (selectedProfessional) {
          updateData.professional_id = selectedProfessional.id
          updateData.company_id = selectedProfessional.company_id
        }

        const { data, error } = await supabase
          .from("project_professionals")
          .update(updateData)
          .eq("id", editingInviteId)
          .select("id, invited_email, invited_service_category_ids, status, invited_at, responded_at")
          .maybeSingle()

        if (error || !data) {
          throw error ?? new Error(tErrors("invite_not_updated"))
        }
      } else {
        let professionalId = selectedProfessional?.id || null
        let companyId = selectedProfessional?.company_id || null
        let isProjectOwner = selectedProfessional && projectClientId === selectedProfessional.user_id
        
        if (!selectedProfessional) {
          const { data: foundProfessional } = await findProfessionalByEmailAction(email)
          if (foundProfessional) {
            professionalId = foundProfessional.id
            companyId = foundProfessional.company_id
            isProjectOwner = projectClientId === foundProfessional.user_id
          }
        }
        
        const inviteData: InviteData = {
          project_id: projectId,
          invited_service_category_ids: [inviteServiceId],
          invited_email: email,
          professional_id: professionalId,
          company_id: companyId,
          is_project_owner: isProjectOwner,
        }

        const { data, error } = await createInvite(supabase, inviteData)

        if (error || !data) {
          throw error ?? new Error(tErrors("invite_not_saved"))
        }
      }

      await refreshProfessionalSection()
      closeInviteModal()
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : tErrors("send_invite_failed"))
    } finally {
      setIsInviteMutating(false)
    }
  }

  // ── Inline card field editing ─────────────────────────────────────────────
  const saveInviteService = async (inviteId: string, newServiceId: string, oldServiceId?: string) => {
    try {
      // Find the current invite to get its serviceIds
      const currentInvite = Object.values(professionalInvites).flat().find(inv => inv.id === inviteId)
      let newServiceIds: string[]
      if (oldServiceId && currentInvite) {
        // Replace old service with new one in the array
        newServiceIds = currentInvite.serviceIds.map(sid => sid === oldServiceId ? newServiceId : sid)
      } else {
        // Fallback: set to single new service
        newServiceIds = [newServiceId]
      }
      const { error } = await supabase
        .from("project_professionals")
        .update({ invited_service_category_ids: newServiceIds } as any)
        .eq("id", inviteId)
      if (error) throw error
      await refreshProfessionalSection()
    } catch {
      toast.error(tToast("service_update_failed"))
    }
    setEditingInviteField(null)
  }

  const saveInviteEmail = async (inviteId: string, newEmail: string) => {
    const trimmed = newEmail.trim()
    if (!trimmed) { setEditingInviteField(null); return }
    if (!EMAIL_REGEX.test(trimmed)) { toast.error(tToast("valid_email")); return }
    const domain = getDomain(trimmed)
    if (domain && BLOCKED_EMAIL_DOMAINS.includes(domain)) { toast.error(tToast("use_company_email")); return }
    try {
      const updateData: Record<string, unknown> = {
        invited_email: trimmed,
        // A different address is a different recipient: the old dispatch
        // stamp must not suppress their invite.
        invite_dispatched_at: null,
      }
      const { data: foundPro } = await findProfessionalByEmailAction(trimmed)
      if (foundPro) {
        updateData.professional_id = foundPro.id
        updateData.company_id = foundPro.company_id
      }
      const { error } = await supabase.from("project_professionals").update(updateData).eq("id", inviteId)
      if (error) throw error
      await refreshProfessionalSection()
    } catch {
      toast.error(tToast("email_update_failed"))
    }
    setEditingInviteField(null)
  }

  const saveInviteCompany = async (inviteId: string, companyId: string | null, companyEmail?: string | null) => {
    // Check if this company is already on the project (including owner)
    if (companyId) {
      const credit = await resolveExistingCredit(companyId, companyEmail, inviteId)
      if (credit.state !== "free") {
        toast.error(credit.state === "owner"
          ? tErrors("owner_already_credited")
          : tErrors("company_already_credited"))
        setEditingInviteField(null)
        setCompanySearchQuery("")
        setCompanySearchResults([])
        setGoogleResults([])
        return
      }
    }
    try {
      const updateData: Record<string, unknown> = { company_id: companyId }
      if (companyId && companyEmail) {
        updateData.invited_email = companyEmail
      }
      // Pre-fill primary service from company profile
      if (companyId) {
        const { data: companyRow } = await supabase
          .from("companies")
          .select("primary_service_id, services_offered")
          .eq("id", companyId)
          .maybeSingle()
        if (companyRow?.primary_service_id) {
          updateData.invited_service_category_ids = [companyRow.primary_service_id]
        }
        // Cache company's services for the dropdown
        if (companyRow?.services_offered?.length) {
          const { data: cats } = await supabase
            .from("categories")
            .select("id, name")
            .in("id", companyRow.services_offered)
          if (cats) {
            setInviteCompanyServices(prev => ({ ...prev, [companyId]: cats }))
          }
        }
      }
      const { error } = await supabase
        .from("project_professionals")
        .update(updateData)
        .eq("id", inviteId)
      if (error) throw error
      await refreshProfessionalSection()
    } catch {
      toast.error(tToast("company_update_failed"))
    }
    setEditingInviteField(null)
    setCompanySearchQuery("")
    setCompanySearchResults([])
    setGoogleResults([])
  }

  // Handle selecting a Google or manual company (tier 2/3)
  const handleSelectTier23Company = async (inviteId: string, name: string, googlePlaceId: string | null, city: string | null) => {
    setPendingTier23({ inviteId, companyName: name, googlePlaceId, city, prefillEmail: null, website: null, domain: null, phone: null, fullAddress: null, country: null, stateRegion: null, editorialSummary: null, googleTypes: null })
    setEditingInviteField({ inviteId, field: "email" })
    setCompanySearchQuery("")
    setCompanySearchResults([])
    setGoogleResults([])

    // For Google Places results, fetch full details for enrichment
    if (googlePlaceId) {
      try {
        const g = (window as any).google
        if (g?.maps) {
          const placesLib = await g.maps.importLibrary("places")
          if (placesLib?.PlacesService) {
            const div = document.createElement("div")
            const service = new placesLib.PlacesService(div)
            service.getDetails(
              { placeId: googlePlaceId, fields: ["website", "formatted_address", "address_components", "international_phone_number", "formatted_phone_number", "editorial_summary", "types"] },
              (place: any, status: string) => {
                if (status === "OK" && place) {
                  const website = place.website ?? null
                  let hostname: string | null = null
                  if (website) {
                    try {
                      hostname = new URL(website).hostname.replace(/^www\./, "")
                      if (["facebook.com", "instagram.com", "linkedin.com", "pinterest.com"].includes(hostname)) {
                        hostname = null
                      }
                    } catch { /* invalid URL */ }
                  }

                  const components = place.address_components ?? []
                  const placeCountry = components.find((c: any) => c.types?.includes("country"))?.long_name ?? null
                  const placeState = components.find((c: any) => c.types?.includes("administrative_area_level_1"))?.long_name ?? null

                  setPendingTier23(prev =>
                    prev && prev.googlePlaceId === googlePlaceId
                      ? {
                          ...prev,
                          prefillEmail: hostname ? `@${hostname}` : prev.prefillEmail,
                          website,
                          domain: hostname,
                          phone: place.international_phone_number ?? place.formatted_phone_number ?? null,
                          fullAddress: place.formatted_address ?? null,
                          country: placeCountry,
                          stateRegion: placeState,
                          editorialSummary: place.editorial_summary?.text ?? null,
                          googleTypes: place.types ?? null,
                        }
                      : prev
                  )
                  // Places has no email field — scrape the company site
                  // for one (footer / contact page) and prefill. Skipped
                  // if the publisher already started typing a local part.
                  if (hostname) {
                    setDialogEmailLoading(true)
                    fetch(`/api/scrape-email?domain=${encodeURIComponent(hostname)}`)
                      .then(r => (r.ok ? r.json() : null))
                      .then(j => {
                        const email = typeof j?.email === "string" ? j.email : null
                        if (!email) return
                        const inp = document.querySelector<HTMLInputElement>(".email-prefix-inp")
                        if (inp && inp.value.trim()) return
                        setPendingTier23(prev =>
                          prev && prev.googlePlaceId === googlePlaceId
                            ? { ...prev, prefillEmail: email }
                            : prev
                        )
                      })
                      .catch(() => {})
                      .finally(() => setDialogEmailLoading(false))
                  }
                }
              }
            )
          }
        }
      } catch { /* Google API not available */ }
    }
  }

  // In-flight lock for saveTier23Company — see comment inside.
  const tier23SavingRef = useRef(false)

  // ── Add-professional dialog form (CREDITS_ADD_FLOW "dialog") ──
  // Staged selection: picking a company no longer saves immediately —
  // the dialog shows service + email fields and an explicit submit.
  const [dialogArcoCompany, setDialogArcoCompany] = useState<null | {
    id: string; name: string; city: string | null; logoUrl: string | null
    email: string | null; ownerId: string | null; domain: string | null
  }>(null)
  const [dialogEmailPrefix, setDialogEmailPrefix] = useState("")
  const [dialogSaving, setDialogSaving] = useState(false)
  /** Email lookup in flight — the field shows a searching placeholder
   *  instead of looking empty/stuck. */
  const [dialogEmailLoading, setDialogEmailLoading] = useState(false)
  /** Credit being changed via the dialog. null = adding a new one.
   *  Company, service and invite email cascade together, so changing
   *  the company runs through the same dialog rather than editing the
   *  name inline and leaving the other two pointing at the old firm. */
  const [editingCreditId, setEditingCreditId] = useState<string | null>(null)

  // Photo drag-to-reorder sensors. Mouse and touch are split on purpose:
  // PointerSensor would treat a 5px touch-scroll as a drag and break
  // scrolling on phones. Mouse drags start after 5px (so tile clicks —
  // lightbox, room menu, delete — still work); touch requires a 250ms
  // press-and-hold; keyboard gives arrow-key reordering for free.
  const photoSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  // Save a tier 2/3 company after email is provided
  const saveTier23Company = async (inviteId: string, email: string) => {
    const trimmed = email.trim()
    if (!trimmed) return
    if (!EMAIL_REGEX.test(trimmed)) { toast.error(tToast("valid_email")); return }
    const domain = getDomain(trimmed)
    if (domain && BLOCKED_EMAIL_DOMAINS.includes(domain)) { toast.error(tToast("use_company_email")); return }
    if (!projectId || !pendingTier23) return

    // The email input calls this from BOTH Enter and blur — when the
    // save's teardown unmounts the input, blur re-fires with the same
    // value and dispatched a second invite email (steellife, Aug 25:
    // two provider sends 9s apart for one credit). One save at a time;
    // after success pendingTier23 is null so the blur echo no-ops, and
    // an error clears the flag for a real retry.
    if (tier23SavingRef.current) return

    // Check if company is already on the project (draft card may have companyId from Arco search)
    const checkCompanyId = draftCard?.companyId ?? null
    if (checkCompanyId) {
      const credit = await resolveExistingCredit(checkCompanyId, trimmed)
      if (credit.state !== "free") {
        toast.error(credit.state === "owner"
          ? tErrors("owner_already_credited")
          : tErrors("company_already_credited"))
        setDraftCard(null)
        setPendingTier23(null)
        setEditingInviteField(null)
        return
      }
    }

    const inviterName = projectOwnerInvite?.companyName ?? t("the_project_owner")
    const projectTitle = detailsForm.projectTitle || t("untitled_project")

    if (!userId) { toast.error(tToast("not_authenticated")); return }

    tier23SavingRef.current = true
    try {
      const result = await createUnlistedCompanyAction({
        name: pendingTier23.companyName,
        email: trimmed,
        city: pendingTier23.city,
        googlePlaceId: pendingTier23.googlePlaceId,
        projectId,
        inviterName,
        projectTitle,
        creatorUserId: userId,
        website: pendingTier23.website,
        domain: pendingTier23.domain,
        phone: pendingTier23.phone,
        address: pendingTier23.fullAddress,
        country: pendingTier23.country,
        stateRegion: pendingTier23.stateRegion,
      })

      if ("duplicate" in result) {
        if (result.matchType === "domain") {
          // Domain match (invited company) — auto-link without popup
          try {
            if (inviteId === "__draft__") {
              const insertData: Record<string, unknown> = {
                project_id: projectId,
                invited_email: trimmed,
                invited_service_category_ids: draftCard?.serviceIds ?? [],
                company_id: result.existingCompanyId,
              }
              const { data: foundPro } = await findProfessionalByEmailAction(trimmed)
              if (foundPro) insertData.professional_id = foundPro.id
              await supabase.from("project_professionals").insert(insertData)
              setDraftCard(null)
            } else {
              await confirmLinkExistingCompanyAction({
                companyId: result.existingCompanyId,
                inviteId,
                projectId,
                email: trimmed,
                inviterName,
                projectTitle,
              })
            }
            await refreshProfessionalSection()
            toast.success(tToast("professional_added"))
          } catch {
            toast.error(tToast("add_professional_failed"))
          }
          setPendingTier23(null)
          setEditingInviteField(null)
          return
        }
        setDupWarning({
          existingId: result.existingCompanyId,
          existingName: result.existingCompanyName,
          existingLogo: result.existingCompanyLogo ?? null,
          existingProjectCount: result.existingCompanyProjectCount ?? 0,
          pendingInviteId: inviteId,
          pendingInput: { name: pendingTier23.companyName, email: trimmed, city: pendingTier23.city, googlePlaceId: pendingTier23.googlePlaceId },
          matchType: result.matchType,
        })
        return
      }

      if ("error" in result) {
        console.error("createUnlistedCompanyAction returned error:", result.error)
        toast.error(result.error)
        // Keep pendingTier23 so user can retry
        setEditingInviteField({ inviteId, field: "email" })
        return
      }

      // Fire-and-forget enrichment (logo + AI description)
      if (pendingTier23.domain) {
        enrichCompanyAction({
          companyId: result.companyId,
          companyName: pendingTier23.companyName,
          website: pendingTier23.website,
          domain: pendingTier23.domain,
          editorialSummary: pendingTier23.editorialSummary,
          googleTypes: pendingTier23.googleTypes,
          city: pendingTier23.city,
          country: pendingTier23.country,
        }).catch(err => console.error("Company enrichment failed:", err))
      }

      // Link company to invite
      if (inviteId === "__draft__") {
        // For draft card: insert new project_professionals row
        const insertData: Record<string, unknown> = {
          project_id: projectId,
          invited_email: trimmed,
          invited_service_category_ids: draftCard?.serviceIds ?? [],
          company_id: result.companyId,
        }
        const { data: foundPro } = await findProfessionalByEmailAction(trimmed)
        if (foundPro) {
          insertData.professional_id = foundPro.id
        }
        // The action dispatched before this row existed, so its stamp
        // found nothing — carry it here or the publish sweep re-sends.
        if (result.emailSent) insertData.invite_dispatched_at = new Date().toISOString()
        const { error } = await supabase.from("project_professionals").insert(insertData)
        if (error) throw error
        setDraftCard(null)
        await refreshProfessionalSection()
        // The action already dispatched the invite when the project is
        // published; sending again from here is what produced the
        // duplicate invite emails. Only fall back to the client-side
        // send when the action did not send.
        if (result.emailSent) {
          toast.success(tToast("invite_email_sent"))
        } else if (result.emailOptedOut) {
          toast.success(tToast("professional_added"), { description: tToast("professional_opted_out") })
        } else {
          sendInviteWithUndo(trimmed, pendingTier23?.companyName)
        }
      } else {
        // For existing card: update company_id and email
        await saveInviteCompany(inviteId, result.companyId, trimmed)
        const isPublished = projectStatus === "published" || projectStatus === "completed"
        if (result.emailSent) {
          // Stamp by id: the dispatcher ran before invited_email was
          // rewritten, so its (project, email) match may have missed.
          await supabase
            .from("project_professionals")
            .update({ invite_dispatched_at: new Date().toISOString() })
            .eq("id", inviteId)
            .is("invite_dispatched_at", null)
          toast.success(tToast("invite_email_sent"))
        } else if (result.emailOptedOut) {
          toast.success(tToast("company_linked"), { description: tToast("professional_opted_out") })
        } else if (isPublished) {
          sendInviteWithUndo(trimmed, pendingTier23?.companyName)
        } else {
          toast.success(tToast("company_linked"))
        }
      }
      setPendingTier23(null)
      setEditingInviteField(null)
    } catch (err) {
      console.error("saveTier23Company error:", err)
      toast.error(tToast("add_professional_failed"))
      // Keep pendingTier23 and re-open email field so user can retry
      setEditingInviteField({ inviteId, field: "email" })
    } finally {
      tier23SavingRef.current = false
    }
  }

  // Handle dedup warning actions
  const handleDupLinkExisting = async () => {
    if (!dupWarning || !projectId) return
    // Final check: is this company already on the project?
    const credit = await resolveExistingCredit(dupWarning.existingId)
    if (credit.state !== "free") {
      toast.error(credit.state === "owner"
        ? tErrors("owner_already_credited")
        : tErrors("company_already_credited"))
      setDupWarning(null)
      return
    }
    const inviterName = projectOwnerInvite?.companyName ?? t("the_project_owner")
    const projectTitle = detailsForm.projectTitle || t("untitled_project")

    if (dupWarning.pendingInviteId === "__draft__") {
      // For draft card, insert row with existing company
      try {
        const updateData: Record<string, unknown> = {
          project_id: projectId,
          invited_email: dupWarning.pendingInput.email,
          invited_service_category_ids: draftCard?.serviceIds ?? [],
          company_id: dupWarning.existingId,
        }
        const { data: foundPro } = await findProfessionalByEmailAction(dupWarning.pendingInput.email)
        if (foundPro) {
          updateData.professional_id = foundPro.id
        }
        const { error } = await supabase.from("project_professionals").insert(updateData)
        if (error) throw error
        setDraftCard(null)
        await refreshProfessionalSection()
        toast.success(tToast("professional_added"))
      } catch {
        toast.error(tToast("add_professional_failed"))
      }
    } else {
      const res = await confirmLinkExistingCompanyAction({
        companyId: dupWarning.existingId,
        inviteId: dupWarning.pendingInviteId,
        projectId,
        email: dupWarning.pendingInput.email,
        inviterName,
        projectTitle,
      })
      if (res.success) {
        await refreshProfessionalSection()
        toast.success(tToast("company_linked"))
      } else {
        toast.error(res.error || tToast("link_company_failed"))
      }
    }
    setDupWarning(null)
    setPendingTier23(null)
    setEditingInviteField(null)
  }

  const handleDupForceCreate = async () => {
    if (!dupWarning || !projectId || !userId) return
    const inviterName = projectOwnerInvite?.companyName ?? t("the_project_owner")
    const projectTitle = detailsForm.projectTitle || t("untitled_project")

    const result = await createUnlistedCompanyAction({
      name: dupWarning.pendingInput.name,
      email: dupWarning.pendingInput.email,
      city: dupWarning.pendingInput.city,
      googlePlaceId: dupWarning.pendingInput.googlePlaceId,
      projectId,
      inviterName,
      projectTitle,
      creatorUserId: userId,
      skipDedup: true,
    })

    if ("error" in result) {
      toast.error(result.error)
    } else if ("success" in result) {
      if (dupWarning.pendingInviteId === "__draft__") {
        try {
          const updateData: Record<string, unknown> = {
            project_id: projectId,
            invited_email: dupWarning.pendingInput.email,
            invited_service_category_ids: draftCard?.serviceIds ?? [],
            company_id: result.companyId,
          }
          // Same stamp reasoning as the draft-card path above.
          if (result.emailSent) updateData.invite_dispatched_at = new Date().toISOString()
          const { error } = await supabase.from("project_professionals").insert(updateData)
          if (error) throw error
          setDraftCard(null)
          await refreshProfessionalSection()
          // Same rule as above: the action's send is the send.
          if (result.emailSent) {
            toast.success(tToast("invite_email_sent"))
          } else if (result.emailOptedOut) {
            toast.success(tToast("professional_added"), { description: tToast("professional_opted_out") })
          } else {
            sendInviteWithUndo(dupWarning.pendingInput.email, dupWarning.pendingInput.name)
          }
        } catch {
          toast.error(tToast("add_professional_failed"))
        }
      } else {
        await saveInviteCompany(dupWarning.pendingInviteId, result.companyId, dupWarning.pendingInput.email)
        toast.success(result.emailSent ? tToast("invite_email_sent") : tToast("company_linked"))
      }
    }
    setDupWarning(null)
    setPendingTier23(null)
    setEditingInviteField(null)
  }

  const searchCompanies = (query: string) => {
    setCompanySearchQuery(query)
    if (companySearchTimer.current) clearTimeout(companySearchTimer.current)
    if (query.trim().length < 2) { setCompanySearchResults([]); setGoogleResults([]); return }
    companySearchTimer.current = setTimeout(async () => {
      setIsSearchingCompanies(true)
      try {
        // Parallel: DB + Google Places
        // Same scope as the create-company modal: every company except
        // deactivated ones. The old status filter hid catalogue/showcase
        // rows (added/prospected/invited), so crediting a company that
        // already existed on Arco silently created a Google duplicate.
        const dbPromise = supabase
          .from("companies")
          .select("id, name, city, logo_url, email, owner_id, domain")
          .ilike("name", `%${query.trim()}%`)
          .neq("status", "deactivated")
          .limit(6)

        const googlePromise = (async (): Promise<GooglePlaceResult[]> => {
          try {
            const g = (window as any).google
            if (!g?.maps) return []

            // With loading=async, places lib must be loaded via importLibrary
            if (!googleAutocompleteService.current) {
              const placesLib = await g.maps.importLibrary("places")
              if (!placesLib?.AutocompleteService) return []
              googleAutocompleteService.current = new placesLib.AutocompleteService()
            }

            const response = await new Promise<any>((resolve) => {
              googleAutocompleteService.current.getPlacePredictions(
                { input: query.trim(), types: ["establishment"], componentRestrictions: { country: "nl" } },
                (predictions: any, status: string) => {
                  if (status === "OK" && predictions) {
                    resolve(predictions)
                  } else {
                    resolve([])
                  }
                }
              )
            })
            return response.slice(0, 5).map((p: any) => ({
              placeId: p.place_id,
              name: p.structured_formatting?.main_text ?? p.description ?? "",
              city: (() => {
                const parts = (p.structured_formatting?.secondary_text ?? "").split(",").map((s: string) => s.trim())
                // secondary_text is typically "Street, City, Country" — pick the part before the last (country)
                return parts.length >= 2 ? parts[parts.length - 2] : parts[0] || null
              })(),
            }))
          } catch (e) {
            console.warn("Google Places search failed:", e)
            return []
          }
        })()

        const [dbResult, googleData] = await Promise.all([dbPromise, googlePromise])
        const dbData = dbResult.data ?? []
        setCompanySearchResults(dbData)

        // Deduplicate: remove Google results that match a DB result by name
        const dbNames = new Set(dbData.map(c => c.name.toLowerCase()))
        setGoogleResults(googleData.filter(g => !dbNames.has(g.name.toLowerCase())))
      } catch {
        setCompanySearchResults([])
        setGoogleResults([])
      }
      setIsSearchingCompanies(false)
    }, 300)
  }

  const saveDraftCard = async (email: string) => {
    const trimmed = email.trim()
    if (!trimmed) return
    if (!EMAIL_REGEX.test(trimmed)) { toast.error(tToast("valid_email")); return }
    const domain = getDomain(trimmed)
    if (domain && BLOCKED_EMAIL_DOMAINS.includes(domain)) { toast.error(tToast("use_company_email")); return }
    if (!projectId) return
    try {
      const updateData: Record<string, unknown> = {
        project_id: projectId,
        invited_email: trimmed,
        invited_service_category_ids: draftCard?.serviceIds ?? [],
      }
      const { data: foundPro } = await findProfessionalByEmailAction(trimmed)
      if (foundPro) {
        updateData.professional_id = foundPro.id
        updateData.company_id = foundPro.company_id
      }
      const { error } = await supabase.from("project_professionals").insert(updateData)
      if (error) throw error
      setDraftCard(null)
      await refreshProfessionalSection()
      toast.success(tToast("professional_added"))
    } catch {
      toast.error(tToast("add_professional_failed"))
    }
  }

  // Save draft card with a DB company (tier 1) — uses company email automatically
  const saveDraftCardWithCompany = async (companyId: string, companyEmail: string | null, isClaimedCompany?: boolean) => {
    if (!projectId) return

    // Check if this company is already on the project (including owner)
    const credit = await resolveExistingCredit(companyId, companyEmail)
    if (credit.state !== "free") {
      toast.error(credit.state === "owner"
        ? tErrors("owner_already_credited")
        : tErrors("company_already_credited"))
      setDraftCard(null)
      setEditingInviteField(null)
      setCompanySearchQuery("")
      setCompanySearchResults([])
      setGoogleResults([])
      return
    }

    if (!companyEmail && !isClaimedCompany) {
      // No email on file — fall back to asking for email via tier 2/3 flow
      const companyName = companySearchResults.find(c => c.id === companyId)?.name ?? ""
      handleSelectTier23Company("__draft__", companyName, null, null)
      setDraftCard(d => d ? { ...d, companyName, companyId } : d)
      void loadCompanyServices(companyId)
      return
    }

    try {
      // Fetch company's primary service, services, and owner email from DB
      const { data: companyRow } = await supabase
        .from("companies")
        .select("primary_service_id, services_offered, email, owner_id")
        .eq("id", companyId)
        .maybeSingle()

      // Resolve email: provided email > company email > owner's auth email
      let resolvedEmail = companyEmail || companyRow?.email || ""
      if (!resolvedEmail && companyRow?.owner_id) {
        const { email: ownerEmail } = await getCompanyOwnerEmailAction(companyId)
        resolvedEmail = ownerEmail || ""
      }

      const serviceIds = draftCard?.serviceIds?.length ? draftCard.serviceIds
        : companyRow?.primary_service_id ? [companyRow.primary_service_id]
        : []

      // If resolved email already exists on this project (e.g. owner owns both project and company),
      // use a unique placeholder to avoid the unique constraint on (project_id, invited_email)
      let finalEmail = resolvedEmail || "pending@arcolist.com"
      const allInvites = Object.values(professionalInvites).flat()
      if (projectOwnerInvite) allInvites.push(projectOwnerInvite)
      if (allInvites.some(inv => inv.email?.toLowerCase() === finalEmail.toLowerCase())) {
        finalEmail = `${companyId.slice(0, 8)}@arcolist.com`
      }
      const inviterName = projectOwnerInvite?.companyName ?? t("the_project_owner")
      const projectTitle = detailsForm.projectTitle || t("untitled_project")

      // Use confirmLinkExistingCompanyAction which has service role access
      // First create a placeholder row, then link the company
      const { error: insertError } = await supabase.from("project_professionals").insert({
        project_id: projectId,
        company_id: companyId,
        invited_email: finalEmail,
        invited_service_category_ids: serviceIds,
      })

      // If RLS blocks the insert, fall back to server action
      let dispatchedByAction = false
      if (insertError) {
        console.error("Direct insert failed, trying server action:", insertError.message)
        const result = await createUnlistedCompanyAction({
          name: companySearchResults.find(c => c.id === companyId)?.name ?? "Company",
          email: finalEmail,
          projectId,
          inviterName,
          projectTitle,
          creatorUserId: userId ?? "",
          skipDedup: true,
        })
        if ("error" in result) throw new Error(result.error)
        dispatchedByAction = result.emailSent
      }
      setDraftCard(null)

      // Cache company's services for the dropdown
      if (companyRow?.services_offered?.length) {
        void loadCompanyServices(companyId)
      }

      const inviteEmail = resolvedEmail && resolvedEmail !== "pending@arcolist.com" ? resolvedEmail : null

      await refreshProfessionalSection()

      if (inviteEmail && !dispatchedByAction) {
        const companyName = companySearchResults.find(c => c.id === companyId)?.name
        sendInviteWithUndo(inviteEmail, companyName ?? undefined)
      } else {
        toast.success(dispatchedByAction ? tToast("invite_email_sent") : tToast("professional_added"))
      }
    } catch (err) {
      console.error("saveDraftCardWithCompany error:", err)
      toast.error(tToast("add_professional_failed"))
    }
    setEditingInviteField(null)
    setCompanySearchQuery("")
    setCompanySearchResults([])
    setGoogleResults([])
  }

  // Dialog form derived state — which company is staged, which domain
  // the invite email uses, and whether the form is complete. The same
  // dialog adds a credit (editingCreditId null) or changes an existing
  // one, so the pending-tier key follows the credit being edited.
  const dialogPendingKey = editingCreditId ?? "__draft__"
  const dialogCompanySelected = Boolean(
    dialogArcoCompany
    || pendingTier23?.inviteId === dialogPendingKey
    || (editingCreditId && draftCard?.companyName),
  )
  const dialogEmailDomain = dialogArcoCompany
    ? (dialogArcoCompany.email?.includes("@")
        ? dialogArcoCompany.email.split("@")[1]
        : dialogArcoCompany.domain?.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? null)
    : pendingTier23?.inviteId === dialogPendingKey
      ? pendingTier23.domain
      // Changing an existing credit: keep its current invite domain.
      : (editingCreditId && draftCard?.email?.includes("@") ? draftCard.email.split("@")[1] : null)
  const dialogEmailOk = (!editingCreditId && Boolean(dialogArcoCompany?.ownerId))
    || (dialogEmailDomain ? dialogEmailPrefix.trim().length > 0 : /\S+@\S+/.test(dialogEmailPrefix))
  /** Which field the dialog is still missing, shown at that field once
   *  someone has pressed the button — never as a standing complaint,
   *  and never collected at the bottom of the form. */
  const [dialogHint, setDialogHint] = useState<null | "service" | "email">(null)
  const canSubmitDialog = Boolean(
    draftCard && dialogCompanySelected && (draftCard.serviceIds.length > 0) && dialogEmailOk,
  )

  /** Open the dialog on an existing credit. Company, service and email
   *  are pre-filled; saving updates that credit rather than adding. */
  const openChangeCreditDialog = (inv: ProfessionalInviteSummary) => {
    setEditingCreditId(inv.id)
    setPendingTier23(null)
    setDialogArcoCompany(null)
    setDraftCard({
      serviceIds: inv.serviceIds ?? [],
      serviceName: inv.serviceIds?.length ? (professionalServices.find(o => o.id === inv.serviceIds[0])?.name ?? "") : "",
      companyName: inv.companyName ?? "",
      companyLogo: inv.companyLogo ?? null,
      companyId: inv.companyId ?? undefined,
      email: inv.email ?? "",
    })
    setDialogEmailPrefix(inv.email?.includes("@") ? inv.email.split("@")[0] : "")
    setCompanySearchQuery("")
    setCompanySearchResults([])
    setGoogleResults([])
    companySearchActive.current = false
    if (inv.companyId) void loadCompanyServices(inv.companyId)
  }

  const submitAddDialog = async () => {
    if (!draftCard || dialogSaving) return
    setDialogSaving(true)
    try {
      const typed = dialogEmailPrefix.trim()
      const composed = dialogEmailDomain && typed && !typed.includes("@")
        ? `${typed}@${dialogEmailDomain}`
        : typed.includes("@") ? typed : null

      if (editingCreditId) {
        // Change an existing credit — company, service and email move
        // together so none is left pointing at the previous firm.
        if (dialogArcoCompany) {
          await saveInviteCompany(editingCreditId, dialogArcoCompany.id, composed ?? dialogArcoCompany.email)
        } else if (pendingTier23?.inviteId === editingCreditId) {
          await saveTier23Company(editingCreditId, composed ?? "")
        } else if (composed && composed !== draftCard.email) {
          await supabase.from("project_professionals").update({ invited_email: composed }).eq("id", editingCreditId)
        }
        await supabase
          .from("project_professionals")
          .update({ invited_service_category_ids: draftCard.serviceIds } as never)
          .eq("id", editingCreditId)
        await refreshProfessionalSection()
        toast.success(tToast("professional_added"))
        setDraftCard(null)
        setEditingCreditId(null)
      } else if (dialogArcoCompany) {
        await saveDraftCardWithCompany(dialogArcoCompany.id, composed ?? dialogArcoCompany.email, !!dialogArcoCompany.ownerId)
      } else if (pendingTier23?.inviteId === "__draft__") {
        await saveTier23Company("__draft__", composed ?? typed)
      }
    } finally {
      setDialogSaving(false)
      setDialogArcoCompany(null)
      setDialogEmailPrefix("")
    }
  }


  const handleDeleteInvite = async (invite: ProfessionalInviteSummary) => {
    if (isInviteMutating) {
      return
    }

    setInviteError(null)
    setIsInviteMutating(true)

    try {
      const { error } = await supabase.from("project_professionals").delete().eq("id", invite.id)
      if (error) {
        throw error
      }
      await refreshProfessionalSection()
    } catch (error) {
      setInviteError(
        error instanceof Error ? error.message : tErrors("update_invite_failed"),
      )
    } finally {
      setIsInviteMutating(false)
    }
  }

  const handleCloseStatusModal = useCallback(() => {
    setShowStatusModal(false)
    setSelectedStatus(currentStatusValue || "")
  }, [currentStatusValue])

  const handleStatusSave = async () => {
    if (!selectedStatus || isPendingAdminReview || !projectId) {
      handleCloseStatusModal()
      return
    }

    await supabase
      .from("project_professionals")
      .update({ status: selectedStatus })
      .eq("project_id", projectId)
      .eq("is_project_owner", true)

    // Sync company listed status
    if (projectOwnerInvite?.companyId) {
      await syncCompanyListedStatus(projectOwnerInvite.companyId)
    }

    setCurrentStatusValue(selectedStatus)
    handleCloseStatusModal()
  }

  // ── Admin review handlers ────────────────────────────────────────────────

  const navigateToNextReview = useCallback(() => {
    const currentIndex = reviewQueue.indexOf(projectId ?? "")
    const remaining = reviewQueue.filter((id) => id !== projectId)
    if (remaining.length > 0) {
      const nextIndex = Math.min(currentIndex, remaining.length - 1)
      router.push(`/dashboard/edit/${remaining[nextIndex]}?review=1`)
    } else {
      toast.success(tToast("all_reviewed"))
      router.push("/admin/projects")
    }
  }, [reviewQueue, projectId, router])

  const handleAdminApprove = useCallback(async () => {
    if (!projectId || isApproving) return
    setIsApproving(true)
    try {
      const result = await setProjectStatusAction({ projectId, status: "published" })
      if (result && "error" in result) {
        toast.error(typeof result.error === "string" ? result.error : tToast("approve_failed"))
        return
      }
      trackProjectPublished(projectId, detailsForm.projectTitle || t("untitled_project"))
      toast.success(tToast("project_approved"))
      navigateToNextReview()
    } catch {
      toast.error(tToast("approve_failed"))
    } finally {
      setIsApproving(false)
    }
  }, [projectId, isApproving, navigateToNextReview])

  const handleAdminReject = useCallback(async () => {
    if (!projectId || isRejecting || (selectedRejectionReasons.length === 0 && !rejectionReason.trim())) return
    setIsRejecting(true)
    try {
      const combinedReason = [
        ...selectedRejectionReasons,
        ...(rejectionReason.trim() ? [rejectionReason.trim()] : []),
      ].join(". ")
      const result = await setProjectStatusAction({ projectId, status: "rejected", rejectionReason: combinedReason })
      if (result && "error" in result) {
        toast.error(typeof result.error === "string" ? result.error : tToast("reject_failed"))
        return
      }
      toast.success(tToast("project_rejected"))
      setShowRejectModal(false)
      setRejectionReason("")
      setSelectedRejectionReasons([])
      setOpenReasonInfo(null)
      navigateToNextReview()
    } catch {
      toast.error(tToast("reject_failed"))
    } finally {
      setIsRejecting(false)
    }
  }, [projectId, isRejecting, rejectionReason, selectedRejectionReasons, navigateToNextReview])


  // ── New handlers for redesigned layout ───────────────────────────────────

  const flashEditSaved = useCallback(() => {
    setEditSaveStatus("saved")
    if (editSaveTimerRef.current) clearTimeout(editSaveTimerRef.current)
    editSaveTimerRef.current = setTimeout(() => setEditSaveStatus("idle"), 2000)
  }, [])

  const saveFieldDirect = useCallback(async (patch: Record<string, unknown>) => {
    if (!projectId || !userId) return
    setEditSaveStatus("saving")
    await supabase.from("projects").update(patch).eq("id", projectId)

    // When project_type_category_id is set via the inline dropdown,
    // also upsert into project_categories so the project shows up in
    // discover filters and admin/categories counts.
    if (patch.project_type_category_id && typeof patch.project_type_category_id === "string") {
      // Remove any existing primary category, then insert the new one
      await supabase
        .from("project_categories")
        .delete()
        .eq("project_id", projectId)
        .eq("is_primary", true)
      await supabase
        .from("project_categories")
        .insert({ project_id: projectId, category_id: patch.project_type_category_id as string, is_primary: true })
    }

    flashEditSaved()
  }, [projectId, userId, supabase, flashEditSaved])

  const handleTitleSave = useCallback((val: string) => {
    setDetailsForm(prev => ({ ...prev, projectTitle: val }))
    void saveFieldDirect({ title: val })
    if (projectId) void saveProjectTranslatedField(projectId, "title", val, locale)
  }, [saveFieldDirect, projectId, locale])

  const handleDescEditFocus = () => {
    descEcRef.current?.classList.add("on")
    setDescEditing(true)
  }

  // Applies a rebalanced intro/body pair: updates state + the uncontrolled
  // contentEditable, and persists whichever part actually changed.
  const applyRebalanced = (intro: string, body: string) => {
    if (intro !== descriptionPlainText) {
      setDetailsForm(prev => ({ ...prev, projectDescription: intro }))
      if (descEditRef.current) descEditRef.current.textContent = intro
      void saveFieldDirect({ description: intro || null })
      if (projectId) void saveProjectTranslatedField(projectId, "description", intro, locale)
    }
    if (body !== seoBodyText.trim()) {
      setSeoBodyText(body)
      if (projectId) void saveProjectTranslatedField(projectId, "seo_body", body, locale)
    }
  }

  const handleDescEditBlur = () => {
    descEcRef.current?.classList.remove("on")
    setDescEditing(false)
    const val = descEditRef.current?.textContent?.trim() ?? ""
    if (val === descriptionPlainText) return
    const { intro, body } = rebalanceIntroBody(val + (seoBodyText.trim() ? "\n\n" + seoBodyText.trim() : ""))
    applyRebalanced(intro, body)
  }

  const saveSpecBarField = (field: string, value: string) => {
    setEditingSpecBar(null)
    void saveFieldDirect({ [field]: value || null })
  }

  // Scope of ruimte: één vak, twee reeksen. Een scope schrijft project_type
  // en maakt het een project; een ruimte schrijft primary_space_id en
  // maakt het een deelproject. De andere kolom gaat leeg.
  const saveScopeChoice = (choice: { scope: string } | { spaceId: string }) => {
    setEditingSpecBar(null)
    if ("scope" in choice) {
      setSpecScope(choice.scope)
      setPrimarySpaceId(null)
      setProjectKind("project")
      void saveFieldDirect({ project_type: choice.scope, primary_space_id: null, kind: "project" })
    } else {
      setSpecScope("")
      setPrimarySpaceId(choice.spaceId)
      setProjectKind("partial")
      void saveFieldDirect({ project_type: null, primary_space_id: choice.spaceId, kind: "partial" })
    }
  }

  useEffect(() => {
    if (!projectId || !hasProjectAccess) return
    let cancelled = false
    const load = async () => {
      // Een admin ziet altijd beide reeksen: de scopes plus elke ruimte
      // waaronder een deelproject kan vallen (de ruimtes van alle
      // diensten met publiceerstand 'partial'), los van wat de eigenaar
      // zelf mag. Zo wordt het poolhouse van een architect een
      // deelproject zonder dat de architect zelf die keuze krijgt.
      if (isAdmin || viewerIsAdmin) {
        const { data: partialServices } = await supabase.from("categories").select("id").eq("publish_scope", "partial")
        const ids = ((partialServices ?? []) as Array<{ id: string }>).map((c) => c.id)
        const { data: links } = ids.length
          ? await supabase.from("service_spaces").select("space_id, spaces(id, slug, sort_order, is_active)").in("service_id", ids)
          : { data: [] }
        const spaces = Array.from(new Map(((links ?? []) as any[])
          .map((l) => l.spaces).filter((sp) => sp && sp.is_active !== false)
          .map((sp) => [sp.id as string, { id: sp.id as string, slug: sp.slug as string, sort: Number(sp.sort_order ?? 0) }])).values())
          .sort((a, b) => a.sort - b.sort)
          .map(({ id, slug }) => ({ id, slug }))
        if (!cancelled) setPublishOptions({ scopes: true, scopeSlugs: [...ALL_SCOPES], spaces })
        return
      }
      const { data: owner } = await supabase
        .from("project_professionals")
        .select("company_id, companies(primary_service_id, services_offered)")
        .eq("project_id", projectId)
        .eq("is_project_owner", true)
        .not("company_id", "is", null)
        .limit(1)
        .maybeSingle()
      const company = (owner as any)?.companies as { primary_service_id: string | null; services_offered: string[] | null } | null
      const serviceIds = Array.from(new Set([company?.primary_service_id, ...(company?.services_offered ?? [])].filter(Boolean))) as string[]
      if (serviceIds.length === 0) { if (!cancelled) setPublishOptions({ scopes: true, scopeSlugs: [...ALL_SCOPES], spaces: [] }); return }
      const [{ data: services }, { data: links }] = await Promise.all([
        supabase.from("categories").select("id, publish_scope, project_scopes").in("id", serviceIds),
        supabase.from("service_spaces").select("service_id, space_id, spaces(id, slug, sort_order, is_active)").in("service_id", serviceIds),
      ])
      // project_scopes (migratie 314) staat nog niet in de gegenereerde types.
      const serviceRows = (services ?? []) as unknown as Array<{ id: string; publish_scope: string; project_scopes: string[] | null }>
      const scopes = serviceRows.map((s) => s.publish_scope)
      const hasProject = scopes.includes("project")
      const hasPartial = scopes.includes("partial")
      // Ruimtes van elke publicerende dienst, ook een architect (tuinhuis).
      const publishing = new Set(serviceRows.filter((s) => s.publish_scope !== "none").map((s) => s.id))
      const spaces = publishing.size > 0
        ? Array.from(new Map(((links ?? []) as any[])
            .filter((l) => publishing.has(l.service_id))
            .map((l) => l.spaces).filter((s) => s && s.is_active !== false)
            .map((s) => [s.id as string, { id: s.id as string, slug: s.slug as string, sort: Number(s.sort_order ?? 0) }])).values())
            .sort((a, b) => a.sort - b.sort)
            .map(({ id, slug }) => ({ id, slug }))
        : []
      // Geen enkele publicerende dienst (bijv. admin bewerkt een project
      // zonder eigenaar): de scopes blijven beschikbaar.
      if (!cancelled) setPublishOptions({ scopes: hasProject || !hasPartial, scopeSlugs: resolveScopeSlugs(serviceRows), spaces })
    }
    void load()
    return () => { cancelled = true }
  }, [projectId, hasProjectAccess, supabase, isAdmin, viewerIsAdmin])

  // City search for specs bar location
  const searchCity = useCallback((query: string) => {
    setCityQuery(query)
    if (citySearchTimer.current) clearTimeout(citySearchTimer.current)
    if (query.trim().length < 2) { setCityResults([]); return }

    citySearchTimer.current = setTimeout(async () => {
      setIsCitySearching(true)
      try {
        const g = (window as any).google
        if (!g?.maps) { setIsCitySearching(false); return }

        if (!cityServiceRef.current) {
          const placesLib = await g.maps.importLibrary("places")
          if (!placesLib?.AutocompleteService) { setIsCitySearching(false); return }
          cityServiceRef.current = new placesLib.AutocompleteService()
        }

        const predictions = await new Promise<any>((resolve) => {
          cityServiceRef.current.getPlacePredictions(
            // locality + administrative_area_level_1: plaatsen én
            // provincies, zonder de postcodes die "(regions)" meebrengt.
            // De hele wereld: buitenlandse projecten staan in de feed, welk
            // land live gaat bepaalt de breadcrumb (migratie 385).
            { input: query.trim(), types: ["locality", "administrative_area_level_1"] },
            (preds: any, status: string) => { resolve(status === "OK" && preds ? preds : []) },
          )
        })

        setCityResults(predictions.slice(0, 5).map((p: any) => ({
          placeId: p.place_id,
          mainText: p.structured_formatting?.main_text ?? "",
          // Provincie en land, zodat Amsterdam niet te verwarren is met
          // een Amsterdam elders; bij Nederland volstaat de provincie.
          secondaryText: (p.structured_formatting?.secondary_text ?? "").replace(/,?\s*(Nederland|Netherlands)$/i, "").trim(),
          isProvince: Boolean(p.types?.includes("administrative_area_level_1")),
        })))
      } catch { setCityResults([]) }
      setIsCitySearching(false)
    }, 300)
  }, [])

  const handleSelectCity = useCallback((mainText: string, placeId?: string, isProvince?: boolean) => {
    setCityQuery("")
    setCityResults([])
    setEditingSpecBar(null)
    if (isProvince) setDetailsForm(prev => ({ ...prev, city: "", region: mainText }))
    else setDetailsForm(prev => ({ ...prev, city: mainText }))
    // Eén Details-call levert de hele plek: provincie, adres, coördinaten en
    // land. Alles gaat mee, zodat er niets van de vorige plek blijft hangen
    // (een project in "Amsterdam" met het adres en land van Dubai). Zonder
    // lookup gaan adres en coördinaten weg en blijft het land Nederland.
    void (async () => {
      let details: { stateRegion: string | null; formattedAddress: string | null; latitude: number | null; longitude: number | null; country: string | null; countryCode: string | null } | null = null
      if (placeId) {
        try {
          const { resolveAddressDetails } = await import("@/lib/places/resolve-address")
          details = await resolveAddressDetails(placeId)
        } catch { details = null }
      }
      const countryCode = details?.countryCode && /^[A-Z]{2}$/.test(details.countryCode) ? details.countryCode : "NL"
      const country = details?.country ?? (countryCode === "NL" ? "Netherlands" : null)
      const regionValue = isProvince ? mainText : details?.stateRegion ?? null
      if (!isProvince && regionValue) setDetailsForm(prev => ({ ...prev, region: regionValue }))
      await saveFieldDirect({
        location: mainText,
        address_city: isProvince ? null : mainText,
        address_region: regionValue,
        address_formatted: details?.formattedAddress ?? [mainText, country].filter(Boolean).join(", "),
        latitude: details?.latitude ?? null,
        longitude: details?.longitude ?? null,
        address_country: country,
        country_code: countryCode,
      })
    })()
  }, [saveFieldDirect])

  // ── Plek (public, migratie 390) ──────────────────────────────────────
  // Zoeken in Google Places (bedrijven, wereldwijd); kiezen neemt naam,
  // website en de plek zelf over — het adres van het hotel is de locatie
  // van het project. Enter zonder keuze bewaart de getypte naam als vrije
  // tekst, zonder Google-verwijzing.
  const searchVenue = useCallback((query: string) => {
    setVenueQuery(query)
    if (venueSearchTimer.current) clearTimeout(venueSearchTimer.current)
    if (query.trim().length < 2) { setVenueResults([]); return }
    venueSearchTimer.current = setTimeout(async () => {
      setIsVenueSearching(true)
      try {
        const { searchEstablishmentPredictions } = await import("@/lib/places/resolve-address")
        setVenueResults(await searchEstablishmentPredictions(query, { worldwide: true }))
      } catch { setVenueResults([]) }
      setIsVenueSearching(false)
    }, 300)
  }, [])

  const saveVenueText = useCallback((name: string) => {
    const trimmed = name.trim()
    setVenueQuery(""); setVenueResults([]); setEditingSpecBar(null)
    if (!trimmed) return
    setVenue({ name: trimmed, placeId: null, website: null })
    void saveFieldDirect({ venue_name: trimmed, venue_place_id: null, venue_website: null })
  }, [saveFieldDirect])

  const handleSelectVenue = useCallback((placeId: string, fallbackName: string) => {
    setVenueQuery(""); setVenueResults([]); setEditingSpecBar(null)
    setVenue({ name: fallbackName, placeId, website: null })
    void (async () => {
      let details: Awaited<ReturnType<typeof import("@/lib/places/resolve-address")["resolveEstablishmentDetails"]>> = null
      try {
        const { resolveEstablishmentDetails } = await import("@/lib/places/resolve-address")
        details = await resolveEstablishmentDetails(placeId)
      } catch { details = null }
      const name = details?.name || fallbackName
      setVenue({ name, placeId, website: details?.website ?? null })
      const patch: Record<string, unknown> = { venue_name: name, venue_place_id: placeId, venue_website: details?.website ?? null }
      // De plek is de locatie: plaats, provincie, adres, coördinaten en land.
      if (details?.city) {
        const countryCode = details.countryCode && /^[A-Z]{2}$/.test(details.countryCode) ? details.countryCode : null
        Object.assign(patch, {
          location: details.city,
          address_city: details.city,
          address_region: details.stateRegion ?? null,
          address_formatted: details.formattedAddress ?? null,
          latitude: details.latitude ?? null,
          longitude: details.longitude ?? null,
          address_country: details.country ?? null,
          ...(countryCode ? { country_code: countryCode } : {}),
        })
        setDetailsForm(prev => ({ ...prev, city: details!.city ?? prev.city, region: details!.stateRegion ?? prev.region }))
      }
      await saveFieldDirect(patch)
    })()
  }, [saveFieldDirect])

  // Location input change handler
  const handleLocationInputChange = (field: string, value: string | boolean) => {
    if (field === "address" && typeof value === "string") {
      handleInputChange("address", value)
    } else {
      setLocationData((prev) => ({
        ...prev,
        [field]: value,
      }))
    }
  }

  // Location toggle handler
  const handleLocationToggleChange = (field: string, value: boolean) => {
    if (field === "shareExactLocation") {
      handleToggleChange(value)
    } else {
      setLocationData((prev) => ({
        ...prev,
        [field]: value,
      }))
    }
  }

  const renderPhotoTourSection = () => {
    if (!hasProjectAccess) {
      return (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-6 body-small text-amber-800">
          {tPhoto("no_access")}
        </div>
      )
    }

    if (!projectId) {
      return (
        <div className="py-16 text-center body-small text-text-secondary">
          {tPhoto("no_project_selected")}
        </div>
      )
    }

    if (isLoadingProject) {
      return <div className="py-16 text-center body-small text-text-secondary">{tPhoto("loading_photos")}</div>
    }

    if (photoProjectLoadError) {
      return (
        <div className="rounded-md border border-red-200 bg-red-50 p-6 body-small text-red-700">
          {photoProjectLoadError}
        </div>
      )
    }

    // Collect all photo IDs that belong to a real space
    const taggedPhotoIds = new Set(
      displayFeatureIds.flatMap(fid => featurePhotos[fid] ?? [])
    )
    const untaggedPhotos = uploadedPhotos.filter(p => !taggedPhotoIds.has(p.id))
    const untaggedCount = untaggedPhotos.length

    // When showing "All", sort photos by space order (exterior first) then untagged last
    const allPhotosSorted = (() => {
      const ordered: UploadedPhoto[] = []
      const used = new Set<string>()
      for (const fid of displayFeatureIds) {
        for (const pid of featurePhotos[fid] ?? []) {
          if (!used.has(pid)) {
            const photo = uploadedPhotos.find(p => p.id === pid)
            if (photo) { ordered.push(photo); used.add(pid) }
          }
        }
      }
      // Append untagged photos at the end
      for (const p of uploadedPhotos) {
        if (!used.has(p.id)) { ordered.push(p); used.add(p.id) }
      }
      return ordered
    })()

    const filteredPhotos = activeEditFeature === "__untagged__"
      ? untaggedPhotos
      : activeEditFeature
        ? (featurePhotos[activeEditFeature] ?? [])
            .map(pid => uploadedPhotos.find(p => p.id === pid))
            .filter((p): p is UploadedPhoto => p != null)
        : allPhotosSorted

    // Drag-to-reorder is only meaningful inside a room: that's where an
    // explicit order is persisted (reorderFeaturePhotos). The All /
    // Untagged views show a derived order, so dragging is disabled there.
    const canDragReorder = Boolean(activeEditFeature && activeEditFeature !== "__untagged__")

    /** Aan- of uitvinken, met shift voor het bereik sinds de vorige
     *  keuze. Stond alleen in de checkbox-handler; de foto zelf roept
     *  hem nu ook aan, want een raster van dertig tegels aanklikken op
     *  een vakje van 18 bij 18 pixels is precisiewerk dat niets
     *  oplevert. */
    const togglePhotoSelection = (photoId: string, shiftKey: boolean) => {
      setSelectedPhotoIds((prev) => {
        const next = new Set(prev)
        if (shiftKey && lastPickedPhotoId) {
          const ids = filteredPhotos.map((p) => p.id)
          const from = ids.indexOf(lastPickedPhotoId)
          const to = ids.indexOf(photoId)
          if (from !== -1 && to !== -1) {
            const [lo, hi] = from < to ? [from, to] : [to, from]
            for (let i = lo; i <= hi; i++) next.add(ids[i])
            return next
          }
        }
        if (next.has(photoId)) next.delete(photoId)
        else next.add(photoId)
        return next
      })
      setLastPickedPhotoId(photoId)
    }

    const handleDragEnd = (event: DragEndEvent) => {
      const { active, over } = event
      if (!over || active.id === over.id || !activeEditFeature) return
      const currentIds = featurePhotos[activeEditFeature] ?? []
      const from = currentIds.indexOf(String(active.id))
      const to = currentIds.indexOf(String(over.id))
      if (from === -1 || to === -1) return
      void reorderFeaturePhotos(activeEditFeature, arrayMove(currentIds, from, to))
    }

    return (
      <>
        {/* Room / feature tabs, with the selection actions parked on
            the same line — they belong to the grid below and there is
            no second row to put them on. */}
        <div className="category-tags" style={{ marginBottom: 24, flexWrap: "wrap", alignItems: "center" }}>
          <button
            className={`category-tag${activeEditFeature === null ? " active" : ""}`}
            onClick={() => setActiveEditFeature(null)}
          >
            {tPhoto("all")}{uploadedPhotos.length > 0 ? ` · ${uploadedPhotos.length}` : ""}
          </button>
          {displayFeatureIds.map(featureId => {
            const fd = getFeatureDisplay(featureId)
            const count = getFeaturePhotoCount(featureId)
            const label = translateSpaceLabel(fd.slug, fd.name)
            return (
              <button
                key={featureId}
                className={`category-tag${activeEditFeature === featureId ? " active" : ""}`}
                onClick={() => setActiveEditFeature(featureId)}
              >
                {label}{count > 0 ? ` · ${count}` : ""}
              </button>
            )
          })}
          {untaggedCount > 0 && (
            <button
              className={`category-tag category-tag--untagged${activeEditFeature === "__untagged__" ? " active" : ""}`}
              onClick={() => setActiveEditFeature("__untagged__")}
            >
              {tPhoto("untagged")} · {untaggedCount}
            </button>
          )}

        </div>


        {/* Selection actions. Their own line rather than the tail of
            the pill row — there they wrapped onto a second line and
            inherited its 24px gap, leaving them floating between the
            filters and the photos they act on. */}
        {selectedPhotoIds.size > 0 && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, marginTop: -14, marginBottom: 10 }}>
            <span style={{ fontSize: 12, color: "#6b6b68" }}>
              {selectedPhotoIds.size} geselecteerd
            </span>
            {/* Ruimte van de hele selectie. Per foto kon het al via het
                balkje onderaan de tegel; dertig keer hetzelfde menu
                openen voor één verhuizing is het werk dat een selectie
                juist hoort weg te nemen.

                Een eigen menu, niet de overlay van de tegel. Die is
                `position: absolute; inset: 0` en hoort bij een tegel,
                die relatief gepositioneerd is. Hier was de dichtstbij
                gepositioneerde voorouder een heel ander blok, dus de
                pillen landden midden over de hero-afbeelding — zichtbaar,
                maar buiten bereik van de muis. */}
            <div style={{ position: "relative" }}>
              <button
                type="button"
                onClick={() => setBulkSpaceOpen((v) => !v)}
                disabled={bulkSpaceBusy}
                style={{
                  height: 28, padding: "0 10px 0 12px", fontSize: 12,
                  display: "inline-flex", alignItems: "center", gap: 5,
                  color: "#1c1c1a", background: "transparent",
                  border: "1px solid var(--arco-rule, #e5e5e4)", borderRadius: 14,
                  cursor: bulkSpaceBusy ? "default" : "pointer", opacity: bulkSpaceBusy ? 0.5 : 1,
                }}
              >
                {bulkSpaceBusy ? "Verplaatsen…" : "Space"}
                {/* Hetzelfde pijltje als op de tegel: zonder dat leest
                    de knop als "doe iets" in plaats van "kies iets". */}
                {!bulkSpaceBusy && (
                  <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M4 6l4 4 4-4" />
                  </svg>
                )}
              </button>

              {bulkSpaceOpen && (
                <>
                  {/* Vangt de klik ernaast. Geen ref en geen effect
                      nodig, en hij sluit ook bij een klik op de foto's. */}
                  <div
                    onClick={() => setBulkSpaceOpen(false)}
                    style={{ position: "fixed", inset: 0, zIndex: 40 }}
                  />
                  <div className="bulk-space-menu">
                    {orderedFeatureOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="bulk-space-item"
                        onClick={async () => {
                          setBulkSpaceOpen(false)
                          setBulkSpaceBusy(true)
                          try {
                            for (const id of Array.from(selectedPhotoIds)) {
                              await movePhotoToSpace(id, opt.id)
                            }
                          } finally {
                            setBulkSpaceBusy(false)
                            setSelectedPhotoIds(new Set())
                            setLastPickedPhotoId(null)
                          }
                        }}
                      >
                        {translateSpaceLabel(opt.slug, opt.name)}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setBulkDeleteOpen(true)}
              style={{
                height: 28, padding: "0 12px", fontSize: 12, fontWeight: 500,
                color: "#b91c1c", background: "transparent",
                border: "1px solid #e5b4b4", borderRadius: 14, cursor: "pointer",
              }}
            >
              {tActions("delete")}
            </button>
            <button
              type="button"
              onClick={() => { setSelectedPhotoIds(new Set()); setLastPickedPhotoId(null) }}
              style={{
                height: 28, padding: "0 12px", fontSize: 12,
                color: "#6b6b68", background: "transparent",
                border: "1px solid var(--arco-rule, #e5e5e4)", borderRadius: 14, cursor: "pointer",
              }}
            >
              {tActions("cancel")}
            </button>
          </div>
        )}

        {/* Confirming a bulk delete. window.confirm renders the
            browser's own dialog, which says "localhost:3000 meldt het
            volgende" above the question — the one moment in this
            screen that looks like it belongs to something else. */}
        {bulkDeleteOpen && (
          <div className="popup-overlay" onClick={() => setBulkDeleteOpen(false)}>
            <div className="popup-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 380 }}>
              <div className="popup-header">
                <h3 className="arco-section-title">
                  {selectedPhotoIds.size} {selectedPhotoIds.size === 1 ? "foto" : "foto's"} verwijderen?
                </h3>
                <button
                  type="button"
                  className="popup-close"
                  onClick={() => setBulkDeleteOpen(false)}
                  aria-label={tActions("close")}
                >
                  ✕
                </button>
              </div>
              <p className="arco-body-text" style={{ marginBottom: 20 }}>
                Dit kan niet ongedaan worden gemaakt.
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setBulkDeleteOpen(false)}
                  style={{
                    height: 34, padding: "0 14px", fontSize: 13,
                    color: "#6b6b68", background: "transparent",
                    border: "1px solid var(--arco-rule, #e5e5e4)", borderRadius: 3, cursor: "pointer",
                  }}
                >
                  {tActions("cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deletePhotos(Array.from(selectedPhotoIds))
                    setSelectedPhotoIds(new Set())
                    setLastPickedPhotoId(null)
                    setBulkDeleteOpen(false)
                  }}
                  style={{
                    height: 34, padding: "0 16px", fontSize: 13, fontWeight: 500,
                    color: "#fff", background: "#b91c1c",
                    border: "none", borderRadius: 3, cursor: "pointer",
                  }}
                >
                  {tActions("delete")}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Photo grid */}
        <DndContext
          sensors={photoSensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
        <SortableContext items={filteredPhotos.map(p => p.id)} strategy={rectSortingStrategy}>
        <div className="photo-edit-grid">
          {/* Add photo tile — first */}
          <label className="photo-add-tile">
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png"
              className="hidden"
              disabled={isUploading}
              onChange={e => {
                const files = e.target.files
                if (files && files.length > 0) {
                  const entries = Array.from(files).map(f => ({
                    name: f.name,
                    thumbnail: URL.createObjectURL(f),
                    status: "uploading" as const,
                  }))
                  setUploadTracker(entries)
                  setShowUploadPopup(true)
                  void handleFileUpload(files)
                }
                e.target.value = ""
              }}
            />
            <Plus size={18} style={{ color: "#c0c0be", marginBottom: 4 }} />
            <span style={{ fontSize: 12, color: "#b8b8b6", letterSpacing: ".03em" }}>
              {isUploading ? tPhoto("uploading") : tPhoto("add_photos")}
            </span>
          </label>
          {filteredPhotos.map((photo, photoIndex) => {
            // Find which space this photo belongs to (excluding building/additional)
            const photoSpace = orderedFeatureOptions.find(opt => (featurePhotos[opt.id] ?? []).includes(photo.id))
            const roomLabel = photoSpace
              ? translateSpaceLabel(photoSpace.slug, photoSpace.name)
              : tPhoto("no_space")
            const isRoomView = activeEditFeature && activeEditFeature !== "__untagged__"
            const isSpaceCover = isRoomView && photoIndex === 0
            const canMoveLeft = isRoomView && photoIndex > 0
            const canMoveRight = isRoomView && photoIndex < filteredPhotos.length - 1

            const handleMove = (direction: "left" | "right") => {
              if (!activeEditFeature) return
              const currentIds = featurePhotos[activeEditFeature] ?? []
              const idx = currentIds.indexOf(photo.id)
              if (idx === -1) return
              const targetIdx = direction === "left" ? idx - 1 : idx + 1
              if (targetIdx < 0 || targetIdx >= currentIds.length) return
              const reordered = [...currentIds]
              ;[reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]]
              void reorderFeaturePhotos(activeEditFeature, reordered)
            }

            // Compare long/short side so portrait photos with the
            // same pixel count as landscape don't get flagged.
            const isLowRes = photo.width != null && photo.height != null && (
              Math.max(photo.width, photo.height) < 1600
              || Math.min(photo.width, photo.height) < 800
            )

            return (
              <SortablePhoto key={photo.id} id={photo.id} disabled={!canDragReorder}>
                {({ setNodeRef, style: dragStyle, handleProps, isDragging }) => (
              <div
                ref={setNodeRef}
                style={dragStyle}
                {...handleProps}
                className={`photo-edit-thumb${isDragging ? " is-dragging" : ""}`}
                {...(photoIndex === 0 ? { "data-tour": "project-photo-tile", "data-photo-id": photo.id } : {})}
              >
                {/* De foto zelf is het aanvinkvlak. Een drag begint pas
                    na 5px (MouseSensor activationConstraint), dus een
                    klik zonder beweging komt hier terecht en een
                    verslepen niet — `isDragging` vangt de rest af. */}
                <img
                  src={photo.url}
                  alt=""
                  onClick={(e) => {
                    if (isDragging) return
                    togglePhotoSelection(photo.id, e.shiftKey)
                  }}
                  style={{ cursor: "pointer" }}
                />

                {/* Herkende producten (admins): stippen op het midden van
                    elk kader; een klik toont soort en beschrijving. */}
                {showDetections && detectionTagsByPhoto.has(photo.id) && (
                  <PhotoBrandDots tags={detectionTagsByPhoto.get(photo.id)!} src={photo.url} width={photo.width} height={photo.height} fit="cover" onSelect={(id) => openReview(id)} />
                )}

                {/* Select — top left, opposite the delete icon.
                    Shift-click takes the range from the last tile you
                    picked, because a grid this long is mostly runs. */}
                <label
                  className="photo-select-box"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={selectedPhotoIds.has(photo.id)}
                    aria-label={`Selecteer foto ${photoIndex + 1}`}
                    onChange={(e) => {
                      const nativeEvent = e.nativeEvent as unknown as { shiftKey?: boolean }
                      togglePhotoSelection(photo.id, Boolean(nativeEvent.shiftKey))
                    }}
                  />
                  <span aria-hidden />
                </label>

                {isSpaceCover && (
                  <div className="photo-cover-badge">
                    <span>{tPhoto("cover_badge")}</span>
                  </div>
                )}

                {/* Low resolution warning badge */}
                {isLowRes && (
                  <div
                    title={tPhoto("low_res_title", { width: photo.width as number, height: photo.height as number })}
                    style={{ position: "absolute", right: 6, top: 6, background: "#f59e0b", color: "white", fontSize: 9, fontWeight: 600, padding: "2px 6px", borderRadius: 3, textTransform: "uppercase", letterSpacing: "0.04em", zIndex: 2, cursor: "help" }}
                  >
                    {tPhoto("low_res_badge")}
                  </div>
                )}

                {/* Reorder arrows — visible on hover when room is selected */}
                {isRoomView && (
                  <div className="photo-reorder-arrows">
                    {canMoveLeft && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleMove("left") }}
                        className="photo-reorder-btn"
                        title={tPhoto("move_left_title")}
                      >
                        <ChevronLeft size={14} />
                      </button>
                    )}
                    {canMoveRight && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleMove("right") }}
                        className="photo-reorder-btn"
                        title={tPhoto("move_right_title")}
                      >
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                )}

                {/* Delete icon — top right */}
                <button
                  className="photo-del-btn"
                  onClick={() => setPhotoDeleteConfirmId(photo.id)}
                  title={tPhoto("delete_photo_title")}
                >
                  <Trash2 size={13} />
                </button>

                {/* Delete confirmation overlay */}
                {photoDeleteConfirmId === photo.id && (
                  <div className="photo-del-confirm">
                    <p>{tPhoto("delete_photo_prompt")}</p>
                    <div className="photo-del-confirm-btns">
                      <button
                        className="photo-del-yes"
                        onClick={() => { deletePhoto(photo.id); setPhotoDeleteConfirmId(null) }}
                      >
                        {tActions("delete")}
                      </button>
                      <button
                        className="photo-del-no"
                        onClick={() => setPhotoDeleteConfirmId(null)}
                      >
                        {tActions("cancel")}
                      </button>
                    </div>
                  </div>
                )}

                {/* Space label — bottom */}
                <div className="photo-room-bar">
                  <button
                    className="photo-room-trigger"
                    onClick={() => setPhotoMoveMenuId(photo.id)}
                  >
                    {roomLabel}
                    <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 6l4 4 4-4" />
                    </svg>
                  </button>
                </div>

                {/* Space picker overlay */}
                {photoMoveMenuId === photo.id && (
                  <div className="photo-space-overlay" onClick={() => setPhotoMoveMenuId(null)}>
                    <div className="photo-space-pills" onClick={(e) => e.stopPropagation()}>
                      {orderedFeatureOptions.map(opt => {
                        const isAssigned = (featurePhotos[opt.id] ?? []).includes(photo.id)
                        return (
                          <button
                            key={opt.id}
                            className={`photo-space-pill${isAssigned ? " active" : ""}`}
                            onClick={() => {
                              setPhotoMoveMenuId(null)
                              if (!isAssigned) {
                                void movePhotoToSpace(photo.id, opt.id)
                              }
                            }}
                          >
                            {translateSpaceLabel(opt.slug, opt.name)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
                )}
              </SortablePhoto>
            )
          })}
        </div>
        </SortableContext>
        </DndContext>

        {/* Empty state */}
        {filteredPhotos.length === 0 && !isUploading && (
          <p style={{ fontSize: 13, color: "#b0b0ae", marginTop: 16 }}>
            {activeEditFeature ? tPhoto("no_photos_in_room") : tPhoto("no_photos_yet")}
          </p>
        )}

      </>
    )
  }

  const renderLocationSection = () => (
    <div className="space-y-6 pb-24 md:pb-0">
      <div className="hidden md:block">
        <h3 className="heading-4 text-foreground">{tLoc("title")}</h3>
        <p className="body-regular text-text-secondary mt-1">{tLoc("subtitle")}</p>
      </div>

      <div className="space-y-8">
        {/* Map Container */}
        <div className="relative">
          {googleMapsApiKey ? (
            <>
              <div className="relative w-full h-96 bg-surface rounded-lg overflow-hidden">
                <div ref={mapContainerRef} className="h-full w-full" />
                <div className="pointer-events-none absolute top-4 left-0 right-0 z-10 flex justify-center px-4">
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={addressInputValue}
                    onChange={(event) => handleLocationInputChange("address", event.target.value)}
                    placeholder={tLoc("search_placeholder")}
                    className="pointer-events-auto w-full max-w-xl px-4 py-3 bg-white border border-border rounded-md shadow-sm text-foreground focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent hover:border-border transition-colors"
                  />
                </div>
                {!isMapsApiLoaded && !mapsError && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/60 text-foreground">
                    {tLoc("loading_map")}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 body-small text-amber-800">
                {tLoc("missing_api_key")}
              </div>
              <input
                type="text"
                value={addressInputValue}
                onChange={(event) => handleLocationInputChange("address", event.target.value)}
                placeholder={tLoc("manual_placeholder")}
                className="w-full px-4 py-3 bg-white border border-border rounded-md text-foreground focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent hover:border-border transition-colors"
              />
            </div>
          )}
          <p className="body-small text-text-secondary mt-2">
            {tLoc("search_hint")}
          </p>
          {mapsError && <p className="body-small text-red-600 mt-2">{mapsError}</p>}
          {detailsErrors.address && <p className="body-small text-red-600 mt-2">{detailsErrors.address}</p>}
          <div className="mt-4 rounded-lg border border-border bg-surface p-4">
            <p className="body-small font-medium text-foreground">{tLoc("selected_address")}</p>
            <p className="mt-1 body-small text-foreground">
              {detailsForm.address
                ? detailsForm.address
                : tLoc("selected_address_empty")}
            </p>
          </div>
        </div>

        {/* Share exact location toggle */}
        <div className="flex items-center justify-between p-4 bg-surface rounded-lg">
          <div>
            <h4 className="heading-5 text-foreground mb-1">{tLoc("share_exact_title")}</h4>
            <p className="body-small text-text-secondary">{tLoc("share_exact_description")}</p>
          </div>
          <button
            type="button"
            onClick={() => handleLocationToggleChange("shareExactLocation", !detailsForm.shareExactLocation)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2 ${
              detailsForm.shareExactLocation ? "bg-secondary" : "bg-surface"
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                detailsForm.shareExactLocation ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {/* Save Button - Sticky on Mobile */}
        <div className="fixed bottom-0 left-0 right-0 p-4 bg-white border-t border-border md:static md:border-0 md:p-0 md:flex md:justify-end z-10">
          <Button variant="secondary" size="sm" onClick={() => void handleSaveLocation()} disabled={locationSaving} className="w-full md:w-auto">
            {locationSaving ? tActions("saving") : tActions("save_location")}
          </Button>
        </div>
      </div>
    </div>
  )

  // Professionals section render function
  const renderProfessionalsSection = () => {
    const serviceMap = new Map(professionalServices.map((service) => [service.id, service]))
    const selectedServices = selectedProfessionalServiceIds.map((id) => {
      const option = serviceMap.get(id)
      if (option) {
        return option
      }
      return {
        id,
        name: id,
        slug: null,
        parentName: null,
        parentSortOrder: null,
        sortOrder: null,
      }
    })

    return (
      <div className="space-y-8">
        <div className="flex items-center justify-between">
          <div className="hidden md:block">
            <h3 className="heading-4 text-foreground">{tTeam("title")}</h3>
            <p className="mt-1 body-regular text-text-secondary">{tTeam("manage_subtitle")}</p>
          </div>
          <button
            type="button"
            onClick={openServiceModal}
            aria-label={tTeam("manage_aria")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-secondary text-white transition-colors hover:bg-secondary-hover ml-auto"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>

        {professionalsError && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-4 body-small text-amber-800">
            {professionalsError}
          </div>
        )}

        {inviteError && !inviteDialogOpen && (
          <div className="rounded-md border border-red-200 bg-red-50 p-4 body-small text-red-700">{inviteError}</div>
        )}

        {professionalsLoading ? (
          <div className="flex items-center gap-2 rounded-lg border border-border bg-white p-6 body-small text-text-secondary">
            <Loader2 className="h-5 w-5 animate-spin" />
            {tTeam("loading")}
          </div>
        ) : (
          <div className="space-y-6">
            {selectedServices.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-surface p-6 body-small text-text-secondary">
                {tTeam("no_services_hint")}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {selectedServices.map((service) => (
                  <ProfessionalServiceCard
                    key={service.id}
                    service={service}
                    invites={professionalInvites[service.id] ?? []}
                    isBusy={isInviteMutating || isUpdatingServices}
                    onInvite={openInviteModal}
                    onDeleteInvite={handleDeleteInvite}
                    onRemoveService={handleRemoveService}
                    getInviteStatusMeta={getInviteStatusMeta}
                    canEditInvite={(invite) => !invite.isOwner && invite.status === "invited"}
                    canDeleteInvite={(invite) => !invite.isOwner}
                    professionals={professionals}
                    onProfessionalDirectSelect={handleProfessionalDirectSelect}
                    userTypes={userTypes}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  const featurePhotoSelectorModal = (
    <FeaturePhotoSelectorModal
      isOpen={Boolean(showPhotoSelector)}
      featureId={showPhotoSelector}
      featureDisplay={currentFeatureDisplay}
      selectablePhotos={selectablePhotos}
      selectedPhotoIds={tempSelectedPhotos}
      coverPhotoId={tempCoverPhoto}
      uploadedPhotosCount={uploadedPhotos.length}
      onReorderPhotos={(reorderedIds) => {
        setTempSelectedPhotos(reorderedIds)
        if (reorderedIds[0]) setTempCoverPhoto(reorderedIds[0])
      }}
      modalUploadErrors={modalUploadErrors}
      isSaving={isSavingSelection}
      isUploading={isUploading}
      modalDragOver={modalDragOver}
      onTogglePhoto={toggleTempPhoto}
      onSetCoverPhoto={setTempCoverPhoto}
      onDeletePhoto={deletePhoto}
      onSave={() => void saveSelectedPhotos()}
      onCancel={cancelPhotoSelection}
      onClose={cancelPhotoSelection}
      onDeleteFeature={showPhotoSelector ? () => void deleteFeature(showPhotoSelector) : undefined}
      canDeleteFeature={Boolean(
        showPhotoSelector && ![BUILDING_FEATURE_ID, ADDITIONAL_FEATURE_ID].includes(showPhotoSelector),
      )}
      onModalDrop={handleModalDrop}
      onModalDragOver={handleModalDragOver}
      onModalDragLeave={handleModalDragLeave}
      onModalFileUpload={handleModalFileUpload}
      onDismissErrors={resetModalUploadErrors}
      taglineValue={tempFeatureTagline}
      onTaglineChange={setTempFeatureTagline}
      highlightValue={tempFeatureHighlight}
      onHighlightChange={setTempFeatureHighlight}
      saveDisabled={false}
      saveLabel={
        tempSelectedPhotos.length > 0 ? tActions("save") + ` (${tempSelectedPhotos.length})` : tActions("save")
      }
    />
  )

  // ── Derived values for the new layout ──────────────────────────────────────
  // Focuspunt van de omslag (migratie 328): een klik op de hero zet het,
  // meteen zichtbaar, en slaat het op. Geen melding: je ziet het effect.
  const coverPhoto = uploadedPhotos.find(p => p.isCover) ?? null
  const coverFocus = coverPhoto
    ? coverFocusOverride?.id === coverPhoto.id
      ? coverFocusOverride
      : coverPhoto.focusX != null && coverPhoto.focusY != null ? { x: coverPhoto.focusX, y: coverPhoto.focusY } : null
    : null
  const pickCoverFocus = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!coverPhoto) return
    const f = focusFromClick(e, coverFocus)
    if (!f) return
    const previous = coverFocusOverride
    setCoverFocusOverride({ id: coverPhoto.id, ...f })
    const { error } = await supabase.from("project_photos").update({ focus_x: f.x, focus_y: f.y } as never).eq("id", coverPhoto.id)
    if (error) { toast.error(error.message); setCoverFocusOverride(previous) }
  }
  const coverPhotoUrl =
    uploadedPhotos.find(p => p.isCover)?.url ??
    getFeatureCoverPhoto(BUILDING_FEATURE_ID) ??
    getFeatureCoverPhoto(ADDITIONAL_FEATURE_ID) ??
    uploadedPhotos[0]?.url ??
    null

  const locationDisplayValue =
    detailsForm.city ||
    detailsForm.region ||
    detailsForm.address ||
    ""

  // Building type label — prefer the canonical translation; fall back to
  // the dropdown option label or the raw slug if neither resolves.
  const buildingTypeLabel =
    translateBuildingTypeInput(detailsForm.buildingType, locale) ??
    sortedBuildingTypeOptions.find(o => o.value === detailsForm.buildingType)?.label ??
    detailsForm.buildingType ??
    ""

  // Combined project type label: prefer category subtype, fall back to building type.
  // Category labels come from the DB unchanged (raw English `name` column) — we
  // run them through translateCategoryName so the NL dashboard sees "Stadswoning"
  // instead of "Townhouse" for a townhouse category, and so on.
  // De Engelse naam van het gekozen type (Hotel, Restaurant & bar): voor
  // het label van de plek op een public project (venueLabel).
  const projectTypeName = (() => {
    if (!detailsForm.projectType) return null
    for (const catId of Object.keys(projectTypeOptionsByCategory)) {
      const match = projectTypeOptionsByCategory[catId]?.find(o => o.value === detailsForm.projectType)
      if (match) return match.label
    }
    return categoryOptions.find(o => o.value === detailsForm.projectType)?.label ?? null
  })()

  const projectTypeLabel = (() => {
    if (detailsForm.projectType) {
      // Check child types across all categories
      for (const catId of Object.keys(projectTypeOptionsByCategory)) {
        const match = projectTypeOptionsByCategory[catId]?.find(o => o.value === detailsForm.projectType)
        if (match) return translateCategoryName(match.label, locale) ?? match.label
      }
      // Check parent categories
      const catMatch = categoryOptions.find(o => o.value === detailsForm.projectType)
      if (catMatch) return translateCategoryName(catMatch.label, locale) ?? catMatch.label
    }
    return buildingTypeLabel
  })()

  const rawStyleLabel =
    sortedProjectStyleOptions.find(o => o.value === detailsForm.projectStyle)?.label ?? ""
  const styleLabel = rawStyleLabel
    ? translateProjectStyle(rawStyleLabel, locale) ?? rawStyleLabel
    : ""

  const flatInvites = useMemo(() => {
    const serviceMap = new Map(professionalServices.map(s => [s.id, s]))
    const serviceOrder = new Map(professionalServices.map((s, i) => [s.id, i]))
    const formatServiceName = (ids: string[], fallback?: string | null) => {
      const sorted = ids.slice().sort((a, b) => (serviceOrder.get(a) ?? 999) - (serviceOrder.get(b) ?? 999))
      const names = sorted
        .map((sid) => {
          const s = serviceMap.get(sid)
          if (!s) return null
          return translateProfessionalService(s.slug ?? s.name, locale) ?? s.name
        })
        .filter(Boolean) as string[]
      if (names.length === 0) {
        const localizedFallback = fallback ? translateProfessionalService(fallback, locale) ?? fallback : null
        return localizedFallback ?? tTeam("select_service")
      }
      if (names.length === 1) return names[0]
      return `${names[0]} +${names.length - 1}`
    }
    // Deduplicate by invite id (since same invite fans out to multiple service buckets)
    const seen = new Set<string>()
    const nonOwner: (ProfessionalInviteSummary & { serviceName: string })[] = []
    for (const invites of Object.values(professionalInvites)) {
      for (const inv of invites) {
        if (inv.isOwner || seen.has(inv.id)) continue
        seen.add(inv.id)
        nonOwner.push({
          ...inv,
          serviceName: formatServiceName(inv.serviceIds),
        })
      }
    }
    // Status leads the ordering: the credits that are already live come
    // first, then the ones still waiting on the professional, then the
    // ones that ended badly. Service order breaks ties inside a band, so
    // the old trade grouping survives within each status.
    // Anything unrecognised sorts at 3 — where a company that exists but
    // is not yet listed belongs.
    const STATUS_RANK: Record<string, number> = {
      live_on_page: 1, // Featured / Uitgelicht
      listed: 2,
      created: 3,
      invited: 4,
      unlisted: 5,
      rejected: 6,
      removed: 7,
    }
    nonOwner.sort((a, b) => {
      const aRank = STATUS_RANK[a.status] ?? 3
      const bRank = STATUS_RANK[b.status] ?? 3
      if (aRank !== bRank) return aRank - bRank
      const aOrder = Math.min(...a.serviceIds.map(id => serviceOrder.get(id) ?? 999))
      const bOrder = Math.min(...b.serviceIds.map(id => serviceOrder.get(id) ?? 999))
      return aOrder - bOrder
    })
    // Owner card always first
    if (projectOwnerInvite) {
      return [{ ...projectOwnerInvite, serviceName: formatServiceName(projectOwnerInvite.serviceIds, projectOwnerInvite.primaryService) }, ...nonOwner]
    }
    return nonOwner
  }, [professionalInvites, professionalServices, projectOwnerInvite])

  return (
    <div className="min-h-screen bg-white">
      <style>{`
        .ec { position: relative; cursor: pointer; }
        .ec::before { content: ''; position: absolute; inset: -10px -14px; border: 1px solid transparent; border-radius: 5px; transition: border-color .18s; pointer-events: none; z-index: 0; }
        .ec:hover::before { border-color: #1c1c1a; }
        .ec.on::before  { border-color: #016D75; }
        .ec.on          { cursor: default; }
        .ec [contenteditable] { cursor: text; outline: none; }
        .ec [contenteditable]:empty::before { content: attr(data-placeholder); color: #c8c8c6; pointer-events: none; }
        .ec-badge { position: absolute; top: -19px; left: -8px; display: flex; align-items: center; gap: 4px; background: #fff; padding: 0 4px; pointer-events: none; z-index: 1; }
        .ec-ico { display: flex; align-items: center; color: #c8c8c6; transition: color .18s; }
        .ec-txt { font-size: 10px; font-weight: 400; letter-spacing: .04em; text-transform: uppercase; color: #c8c8c6; white-space: nowrap; transition: color .15s; }
        .ec:hover .ec-ico, .ec:hover .ec-txt { color: #1c1c1a; }
        .ec.on    .ec-ico, .ec.on    .ec-txt { color: #016D75; }
        .spec-item-edit { padding: 0; text-align: center; position: relative; cursor: pointer; transition: background .15s; z-index: 2; }
        .spec-item-edit::before { content: ''; position: absolute; inset: -32px -6px; border: 1px solid transparent; border-radius: 5px; pointer-events: none; transition: border-color .18s; background: white; z-index: -1; }
        .spec-item-edit:hover::before   { border-color: #1c1c1a; }
        .spec-item-edit.editing::before { border-color: #016D75; }
        .spec-item-edit .ec-badge { top: -40px; left: 50%; transform: translateX(-50%); padding: 0 6px; background: #fff; z-index: 2; }
        @media (max-width: 768px) {
          .edit-specs-bar { grid-template-columns: repeat(2, 1fr) !important; gap: 84px 16px !important; padding: 36px 0 !important; }
          .spec-item-edit::before { inset: -36px -8px; }
          .spec-item-edit .ec-badge { top: -44px; }
          .credits-grid { grid-template-columns: 1fr; }
          /* On mobile the credits grid drops to 1 column and each
             card stretches to full width. The default ::before
             overlay uses inset -14px which then pokes 14px into
             .wrap's 20px padding, making the hover outline / edit
             badge look wider than the surrounding text margins.
             Zeroing the horizontal inset keeps everything inside
             the text column. */
          .credit-card-edit::before { inset: -10px 0; }
          .add-pro-tile::before     { inset: -10px 0; }
          .edit-details-header { padding-left: 24px !important; padding-right: 24px !important; padding-top: 48px !important; padding-bottom: 48px !important; }
          .setup-nav-cta { font-size: 12px !important; padding: 6px 12px !important; white-space: nowrap; }
        }
        .spec-item-edit:hover   .ec-ico, .spec-item-edit:hover   .ec-txt { color: #1c1c1a; }
        /* Boven de ruimtekiezer op de fototegels (.photo-space-overlay, z-index 10),
           die later in de pagina staat; onder de pop-ups (480+). */
        .spec-item-edit.editing { z-index: 50; }
        .spec-item-edit.editing .ec-ico, .spec-item-edit.editing .ec-txt { color: #016D75; }
        .spec-item-edit.editing .spec-eyebrow { color: #016D75; }
        .dd-panel { position: absolute; left: 50%; transform: translateX(-50%); background: #fff; border: 1px solid #e8e8e6; border-radius: 7px; box-shadow: 0 12px 40px rgba(0,0,0,.12); overflow: hidden; overflow-y: auto; min-width: 180px; z-index: 20; top: calc(100% + 4px); }
        .dd-row { display: flex; align-items: center; justify-content: space-between; padding: 9px 14px; cursor: pointer; transition: background .1s; font-size: 13px; font-weight: 300; color: #1c1c1a; }
        .dd-row:hover { background: #f5f5f3; }
        .dd-row.sel   { font-weight: 500; }
        .dd-check     { color: #016D75; font-size: 11px; }
        .dd-group-label { padding: 8px 14px 4px; font-size: 11px; font-weight: 500; color: #a1a1a0; text-transform: uppercase; letter-spacing: .04em; }
        .spec-inp { width: 100%; text-align: center; font-size: 15px; font-weight: 400; color: #1c1c1a; background: transparent; border: none; border-bottom: 1px solid rgba(1,109,117,.3); outline: none; padding: 0 0 2px; font-family: inherit; }
        .spec-inp-inline { width: 100%; text-align: center; font-size: 15px; font-weight: 400; color: #1c1c1a; background: transparent; border: none; border-bottom: 1px solid transparent; outline: none; padding: 0 0 2px; font-family: inherit; cursor: pointer; line-height: 1.3; -moz-appearance: textfield; }
        .spec-inp-inline::-webkit-outer-spin-button, .spec-inp-inline::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .spec-inp-inline::placeholder { color: #b0b0ae; }
        .spec-inp-inline:read-only { pointer-events: none; }
        .spec-item-edit.editing .spec-inp-inline { border-bottom-color: rgba(1,109,117,.3); cursor: text; pointer-events: auto; }
        [contenteditable]:focus { outline: none; }
        [contenteditable]:empty:before { content: attr(data-placeholder); color: #b0b0ae; pointer-events: none; }
        .hero-add-photo-cta:hover { opacity: 0.8 !important; }
        .hero-cover-btn { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 2; display: inline-flex; align-items: center; gap: 7px; font-family: var(--font-sans); font-size: 13px; font-weight: 400; color: #fff; background: rgba(0,0,0,.45); border: 1px solid rgba(255,255,255,.25); border-radius: 100px; padding: 8px 18px; cursor: pointer; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); transition: background .15s, border-color .15s; }
        .hero-cover-btn:hover { background: rgba(0,0,0,.6); border-color: rgba(255,255,255,.4); }
        .hero-focus-hint { position: absolute; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 2; font-family: var(--font-sans); font-size: 11px; color: #fff; background: rgba(0,0,0,.4); border-radius: 100px; padding: 4px 12px; pointer-events: none; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); white-space: nowrap; }

        /* ── Professionals grid ── */
        .credit-card-edit { position: relative; text-align: center; display: block; cursor: pointer; }
        .credit-card-edit::before { content: ''; position: absolute; inset: -10px -14px; border: 1px solid transparent; border-radius: 5px; transition: border-color .18s; pointer-events: none; z-index: 0; }
        .credit-card-edit:hover::before { border-color: #1c1c1a; }
        .credit-card-edit .ec-badge { top: -19px; left: -8px; padding: 0 4px; background: #fff; z-index: 1; }
        .credit-card-edit:hover .ec-ico, .credit-card-edit:hover .ec-txt { color: #1c1c1a; }
        .card-del { position: absolute; top: -6px; right: -10px; width: 30px; height: 30px; border-radius: var(--radius-sm); display: flex; align-items: center; justify-content: center; cursor: pointer; background: rgba(0,0,0,.45); color: #fff; border: 1px solid rgba(255,255,255,.2); opacity: 0; transition: opacity .15s, background .12s; z-index: 2; }
        .credit-card-edit:hover .card-del { opacity: 1; }
        .card-del:hover { background: rgba(210,40,40,.75) !important; border-color: transparent !important; }
        .add-pro-tile { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; align-self: stretch; min-height: 188px; }
        .add-pro-tile::before { content: ''; position: absolute; inset: -10px -14px; border: 1px dashed #c8c8c6; border-radius: 5px; transition: border-color .18s, background .18s; pointer-events: none; }
        .add-pro-tile:hover::before { border-color: #016D75; background: rgba(1,109,117,.03); }
        .add-pro-tile:hover .add-pro-icon { color: #016D75; }

        /* ── Credited professionals: row layout (CREDITS_EDIT_LAYOUT
           "rows"). Identical DOM/state to the grid cards, reflowed into
           management rows — icon · name · service · email/status.
           Rollback: flip CREDITS_EDIT_LAYOUT to "grid". ── */
        /* The card grid is centred in a 1400px box (globals). A row
           list must instead share the section header's left edge, or the
           title and the rows read as two different columns. */
        .credits-rows { display: flex; flex-direction: column; gap: 0; max-width: none; margin: 0; }
        .credits-rows-head { display: flex; align-items: center; gap: 18px; padding: 0 8px 10px; border-bottom: 1px solid #eeeeed; }
        .credits-rows .company-search-menu { left: 0; transform: none; }
        .credits-rows .service-menu { left: 0; transform: none; }
        .credits-rows-head-icon { flex: 0 0 44px; }
        @media (max-width: 768px) { .credits-rows-head { display: none; } }
        .credits-rows .credit-card-edit { display: flex; align-items: center; gap: 18px; text-align: left; padding: 13px 8px; margin: 0; border-bottom: 1px solid #eeeeed; }
        .credits-rows .credit-card-edit::before { inset: 0 -6px; }
        .credits-rows .credit-card-edit .ec-badge { display: none; }
        .credits-rows .card-del { top: 50%; transform: translateY(-50%); right: 4px; }
        .credits-rows .credit-icon { order: -2; width: 44px; height: 44px; margin: 0; flex-shrink: 0; }
        .credits-rows .credit-icon-initials { font-size: 15px; }
        .credits-rows .credit-slot-name { order: -1; flex: 1 1 auto; min-width: 0; width: auto !important; margin: 0 !important; }
        /* Uniform row typography: name, service and email all 14px
           regular — no eyebrow caps, no editable underlines (the row
           hover outline + cursor already signal editability). */
        .credits-rows .credit-slot-name h3 { margin: 0; font-size: 14px; font-weight: 400; color: var(--arco-black); line-height: 1.5; display: block; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        /* Editing must not move the text: the shared card input is
           center-aligned for the old card layout — left-align it here
           and match the row typography exactly. */
        .credits-rows .credit-card-edit .card-field-inp { text-align: left; font-size: 14px; font-weight: 400; line-height: 1.5; }
        .credits-rows .credit-card-edit .email-prefix-inp { text-align: left; }
        .credits-rows .credit-slot-service .arco-eyebrow { font-size: 14px; font-weight: 400; letter-spacing: 0; text-transform: none; color: var(--text-secondary, #6b6b68); line-height: 1.5; }
        .credits-rows .credit-card-edit .editable-hint { border-bottom-color: transparent; }
        .credits-rows .credit-slot-service .editable-hint:hover { border-bottom-color: #1c1c1a; }
        .credits-rows .credit-slot-name .editable-hint,
        .credits-rows .credit-slot-name .editable-hint:hover { border-bottom-color: transparent; }
        .credits-rows .credit-slot-service { order: 0; flex: 0 0 190px; margin: 0 !important; }
        .credits-rows .credit-card-edit > .arco-card-subtitle { order: 1; flex: 0 0 250px; margin: 0 !important; }
        /* Service and contact are peer attributes of the same row, so they
           share one colour. The inherited .arco-card-subtitle grey
           (#a1a1a0) was both a false hierarchy and below the 4.5:1
           contrast floor. */
        .credits-rows .credit-slot-email { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-secondary, #6b6b68); }
        /* Service and email share one edit affordance: a pencil that
           appears on hover, a dashed rule under the editable text only
           (for email that is the local part, never the fixed domain),
           and primary colour while the field is open. */
        .credits-rows .credit-edit-pencil { display: inline-block; vertical-align: middle; margin-left: 6px; opacity: 0; color: #a1a1a0; transition: opacity .15s; }
        .credits-rows .credit-card-edit:hover .credit-edit-pencil { opacity: 1; }
        /* Delete confirm: the row dims (clear "this one is about to
           go"), with the question and answers kept at the right end
           where the trash sits, so the pointer doesn't travel. */
        /* Same scrim as the photo confirm, spanning the row's full
           outlined box (the ::before outline sits at inset 0 -6px, so a
           plain inset:0 left a light ring around the overlay). Question
           and buttons stay at the right end, by the trash. */
        .credits-rows .card-del-confirm { position: absolute; inset: 0 -6px; background: rgba(0,0,0,.7); flex-direction: row; align-items: center; justify-content: flex-end; gap: 14px; padding: 0 14px; border-radius: 5px; z-index: 4; }
        .credits-rows .card-del-confirm p { color: #fff; font-size: 13px; font-weight: 500; margin: 0; white-space: nowrap; }
        .credits-rows .credit-email-local { border-bottom: 1px dashed transparent; transition: border-color .15s; }
        .credits-rows .credit-slot-email:hover .credit-email-local { border-bottom-color: #1c1c1a; }
        /* --arco-mid-grey is not defined anywhere in the app, so this
           rule never rendered; the domain simply inherits the cell now. */
        .credits-rows .credit-slot-email .credit-email-domain { color: inherit; }
        /* A first name reads as a person next to an address without help
           from colour, so it sits at the same weight as its neighbours. */
        .credits-rows .credit-contact-known { color: var(--text-secondary, #6b6b68); }
        /* Open editors read as primary. */
        .credits-rows .email-prefix-inp { color: #016D75; }
        .credits-rows .credit-slot-status { order: 2; flex: 0 0 130px; justify-content: flex-start !important; margin: 0 !important; }
        /* The global .status-pill is 10px, tuned for dense admin tables.
           These rows sit at the same scale as a Listings project card, so
           the pill matches that card's 12px chip instead. Scoped here so
           the admin tables keep their tighter size. */
        .credits-rows .credit-slot-status .status-pill { font-size: 12px; padding: 3px 10px; }
        .credits-rows .add-pro-tile { min-height: 56px; flex-direction: row; gap: 10px; justify-content: flex-start; padding: 0 8px; margin-top: 10px; }
        .credits-rows .add-pro-tile::before { inset: 0 -6px; }
        /* Empty state uses the shared .arco-banner (highlight tier);
           only its position in the list is local. */
        .credits-rows .credits-empty { margin-top: 10px; }


        /* ── Add-professional dialog (CREDITS_ADD_FLOW "dialog") ──
           The draft card, lifted out of the list: centered popup on
           desktop, bottom sheet on mobile. Children restacked into a
           form — title, company search, email, service. */
        .add-pro-overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.4); z-index: 480; }
        .credits-grid .credit-card-edit.add-pro-modal { position: fixed; z-index: 490; top: 50%; left: 50%; transform: translate(-50%,-50%); width: min(480px, calc(100vw - 32px)); background: #fff; border-radius: 12px; border-bottom: none; box-shadow: 0 24px 80px rgba(0,0,0,.18); padding: 0; margin: 0; text-align: left; max-height: calc(100vh - 64px); overflow: auto !important; display: flex !important; flex-direction: column; align-items: stretch !important; gap: 0; cursor: default; }
        /* Sticky, because the form below it can run past the viewport
           once every category is open — the title and the way out stay
           where you left them. */
        .add-pro-modal-head { order: -2; position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; padding: 20px 28px; background: var(--arco-off-white); border-radius: 12px 12px 0 0; flex-shrink: 0; }
        .credit-card-edit.add-pro-modal::before { display: none; }
        .add-pro-modal .ec-badge { display: none !important; }
        .add-pro-modal .credit-icon { display: none; }
        .add-pro-modal .add-pro-selected .credit-icon { display: flex; }
        .add-pro-modal .card-del { display: none; }
        /* Dialog form: dedicated search / email / submit blocks; the
           legacy name + subtitle slots are hidden (the service slot
           stays — it IS the service dropdown field, revealed once a
           company is staged). Flex order: head(-2) hint(-1) search(1)
           service(3) email(4) footer(6). */
        .add-pro-modal .credit-slot-name { display: none !important; }
        .add-pro-modal > .arco-card-subtitle { display: none !important; }
        .add-pro-search { order: 1; margin: 0 28px; }
        /* Only the list scrolls. The dialog itself stays where it is —
           on a phone a sheet that scrolls as a whole takes the field you
           are typing in with it, and you lose sight of what you typed. */
        .add-pro-search .company-lookup-rows { max-height: 42vh; overflow-y: auto; overscroll-behavior: contain; }
        .add-pro-search .form-input:focus { border-color: var(--arco-black); }
        /* The results list is .company-lookup* in globals.css now —
           see components/company-lookup.tsx. */
        /* Selected state: the modal becomes a grid so the icon spans the
           name + service rows — one connected list item — with the email
           aligned to the same content column. display:contents lets the
           icon and name escape their wrapper into the grid, so the
           service slot (a sibling in the draft-card DOM) can sit
           directly under the name without moving any markup. */
        .add-pro-selected { order: 2; display: contents; }
        .credits-grid .credit-card-edit.add-pro-modal.add-pro-has-company { display: grid !important; align-items: center !important; grid-template-columns: 44px 14px minmax(0, 1fr); align-items: center; padding: 0 28px 28px; row-gap: 2px; }
        /* Rows are pinned, not auto-placed: the mobile row-layout rules
           (.credits-rows .credit-slot-service { grid-row: 2 }) also match
           inside this dialog and would otherwise push the service above
           the name. head 1 · icon 2-3 · name 2 · service 3 · email/footer
           auto-place after. */
        .credits-grid .add-pro-modal.add-pro-has-company .add-pro-modal-head { grid-column: 1 / -1; grid-row: 1; margin: 0 -28px 10px; }
        .credits-grid .add-pro-modal.add-pro-has-company .add-pro-selected .credit-icon { grid-column: 1; grid-row: 2 / 4; display: flex; width: 44px; height: 44px; margin: 0; }
        .credits-grid .add-pro-modal.add-pro-has-company .add-pro-name-row { grid-column: 3; grid-row: 2; align-self: end; }
        .add-pro-name-row { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
        .add-pro-name { font-size: 15px; font-weight: 500; color: var(--arco-black); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .add-pro-change { background: none; border: none; padding: 0; font-size: 12px; color: #016D75; cursor: pointer; flex-shrink: 0; }
        .add-pro-change:hover { text-decoration: underline; }
        /* The draft card's own service dropdown stays hidden here: in the
           dialog the choice is made with pills further down, and the line
           under the name is a subtitle, not a control. */
        .add-pro-modal .credit-slot-service { display: none; }
        .credits-grid .add-pro-modal.add-pro-has-company .add-pro-sub { grid-column: 3; grid-row: 3; align-self: start; font-size: 13px; color: var(--arco-mid-grey); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        /* Full width, under the icon + name block: a pill row indented to
           the name column would wrap after three pills. Order 5 puts it
           after the email (4) and before the footer (6) — company, then
           how to reach them, then what they did. */
        .add-pro-services { order: 5; }
        /* The list of services is the only thing here that can run long,
           so it is the only thing that scrolls. Everything the reader
           needs to finish — the address above, the button below — stays
           put. */
        .add-pro-services-scroll { max-height: 38vh; overflow-y: auto; overscroll-behavior: contain; }
        .credits-grid .add-pro-modal.add-pro-has-company .add-pro-services { grid-column: 1 / -1; margin-top: 18px; }
        .add-pro-services .service-pill-group:first-of-type { margin-top: 4px; }
        /* Full width, like the pills under it: indented to the name
           column it was the only block in the form with its own left
           edge. */
        .credits-grid .add-pro-modal.add-pro-has-company .add-pro-email { grid-column: 1 / -1; margin: 18px 0 0 !important; }
        /* Position only — the field itself is .form-email in globals.css,
           the same split address field /design documents. */
        .add-pro-email { order: 4; padding: 0; background: transparent; border: none; }
        .credits-grid .add-pro-modal.add-pro-has-company .add-pro-footer { grid-column: 1 / -1; margin: 20px 0 0 !important; }
        .add-pro-footer { order: 6; margin: 20px 28px 28px; display: flex; justify-content: flex-end; }
        .add-pro-modal .editable-hint { border-bottom: none; }
        .add-pro-modal .card-field-inp, .add-pro-modal .email-prefix-inp { border-bottom: none; text-align: left; font-size: 15px; }
        .add-pro-modal .service-menu { left: -1px; right: -1px; transform: none; min-width: 0; top: calc(100% + 8px); border: 1px solid var(--arco-rule); border-radius: 3px; box-shadow: 0 8px 28px rgba(0,0,0,.14); }
        @media (max-width: 768px) {
          .credits-grid .credit-card-edit.add-pro-modal { top: auto; bottom: 0; left: 0; right: 0; transform: none; width: 100%; border-radius: 14px 14px 0 0; padding: 0 0 calc(16px + env(safe-area-inset-bottom)); max-height: 82vh; overflow: auto; animation: addProSheetUp .28s cubic-bezier(.16,1,.3,1); grid-template-columns: none; column-gap: 0; row-gap: 0; }
          .add-pro-modal-head { border-radius: 14px 14px 0 0; }
          .add-pro-modal .credit-slot-service { margin-left: 18px !important; margin-right: 18px !important; }
          .add-pro-search, .add-pro-email { margin-left: 18px !important; margin-right: 18px !important; }
          .add-pro-footer { margin: 16px 18px calc(16px + env(safe-area-inset-bottom)) !important; }
        }
        @keyframes addProSheetUp { from { transform: translateY(18%); opacity: .5; } to { transform: translateY(0); opacity: 1; } }
        @media (max-width: 768px) {
          /* Mobile: the add-professional popup's lockup — icon spanning
             name + service (one connected item), status pill top-right,
             email on its own line under the service. Same DOM as desktop. */
          .credits-rows .credit-card-edit {
            display: grid !important;
            grid-template-columns: 44px minmax(0, 1fr) auto;
            column-gap: 14px; row-gap: 0;
            align-items: center;
          }
          .credits-rows .credit-icon { grid-row: 1 / 3; grid-column: 1; width: 44px; height: 44px; align-self: center; }
          .credits-rows .credit-icon-initials { font-size: 15px; }
          .credits-rows .credit-slot-name { grid-row: 1; grid-column: 2; min-width: 0; align-self: end; }
          .credits-rows .credit-slot-name h3 { font-size: 15px; font-weight: 500; line-height: 1.35; }
          .credits-rows .credit-card-edit .card-field-inp { font-size: 15px; font-weight: 500; line-height: 1.35; }
          .credits-rows .credit-slot-status { grid-row: 1; grid-column: 3; justify-self: end; align-self: start; margin: 0 !important; }
          .credits-rows .credit-slot-service { grid-row: 2; grid-column: 2 / 4; flex: none; align-self: start; margin-top: 2px !important; }
          .credits-rows .credit-slot-service .arco-eyebrow { font-size: 13px; line-height: 1.4; }
          .credits-rows .credit-card-edit > .arco-card-subtitle { grid-row: 3; grid-column: 2 / 4; min-width: 0; margin-top: 6px !important; padding-right: 34px; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          /* Trash: out of the grid flow, bottom-right beside the email
             (which reserves its width) — never over the status pill. */
          .credits-rows .card-del { top: auto; bottom: 10px; right: 0; transform: none; width: 26px; height: 26px; }
        }
        .add-pro-tile:hover .add-pro-label { color: #016D75; }
        .card-del-confirm { position: absolute; inset: -10px -14px; background: rgba(0,0,0,.7); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; z-index: 10; border-radius: 5px; }
        .card-del-confirm p { color: #fff; font-size: 13px; font-weight: 500; margin: 0; }
        .editable-hint { border-bottom: 1px dashed #d4d4d2; transition: border-color .15s; cursor: pointer; }
        .editable-hint:hover { border-color: #1c1c1a; }
        .card-field-inp { width: 100%; text-align: center; background: transparent; border: none; border-bottom: 1px dashed #d4d4d2; outline: none; padding: 0; margin: 0; font-family: var(--font-sans); }
        .email-prefix-inp { text-align: right; background: transparent; border: none; border-bottom: 1px dashed #016D75; outline: none; padding: 0; margin: 0; font: inherit; }
        .company-search-menu { position: absolute; left: 50%; transform: translateX(-50%); top: calc(100% + 6px); background: #fff; border: 1px solid #e8e8e6; border-radius: var(--radius-sm); box-shadow: 0 8px 28px rgba(0,0,0,.14); min-width: 280px; padding: 4px 0; z-index: 30; max-height: 240px; overflow-y: auto; }
        .company-search-row { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 7px 13px; font-size: 12.5px; font-weight: 300; color: #1c1c1a; cursor: pointer; gap: 8px; transition: background .1s; background: none; border: none; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .company-search-row:hover { background: #f5f5f3; }
        .company-search-row.sel { font-weight: 500; }
        .service-menu { position: absolute; left: 50%; transform: translateX(-50%); top: calc(100% + 10px); background: var(--background, #fff); border: 1px solid var(--arco-rule, #e8e8e6); border-radius: 4px; box-shadow: 0 8px 32px rgba(0,0,0,.09); min-width: 224px; padding: 8px 0; z-index: 30; max-height: 320px; overflow-y: auto; }
        .service-menu-overlay { position: fixed; inset: 0; z-index: 10; }
        /* On a phone a menu hung off a table cell is unreachable: it
           opens half off-screen and scrolls the row out from under
           itself. Same sheet as the add-professional dialog — up from
           the bottom, full width, over a scrim. */
        @media (max-width: 768px) {
          .service-menu-overlay { z-index: 489; background: rgba(0, 0, 0, 0.4); }
          .credits-rows .service-menu, .credits-grid .service-menu {
            position: fixed; left: 0; right: 0; bottom: 0; top: auto; transform: none;
            width: 100%; min-width: 0; max-width: none; max-height: 70vh;
            border-radius: 14px 14px 0 0; border-left: none; border-right: none; border-bottom: none;
            padding: 8px 0 calc(16px + env(safe-area-inset-bottom));
            box-shadow: 0 -12px 40px rgba(0, 0, 0, .18);
            animation: addProSheetUp .28s cubic-bezier(.16, 1, .3, 1);
            z-index: 490;
          }
        }
        /* Rows mirror the discover filter dropdowns (filter-dropdown-option
           + filter-checkbox from globals.css); button reset on top. */
        .service-menu .filter-dropdown-option { width: 100%; border: none; background: transparent; font: inherit; text-align: left; }
        .service-menu .filter-dropdown-option:hover { background: var(--arco-surface, #f5f5f4); }
        .service-menu .filter-dropdown-option.disabled { opacity: .45; cursor: default; }
        .service-menu .filter-dropdown-option.disabled:hover { background: transparent; }
        .service-group-label { padding: 8px 13px 4px; font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: #a1a1a0; pointer-events: none; }
        .service-row { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 6px 13px 6px 20px; font-size: 12.5px; font-weight: 300; color: #1c1c1a; cursor: pointer; gap: 8px; transition: background .1s; background: none; border: none; text-align: left; }
        .service-row:hover { background: #f5f5f3; }
        .service-row.sel { font-weight: 500; }
        .service-row.disabled { opacity: 0.35; cursor: not-allowed; }
        .service-row.disabled:hover { background: none; }
        .company-search-add { display: flex; align-items: center; gap: 7px; width: 100%; padding: 7px 13px; font-size: 12.5px; font-weight: 400; color: #016D75; cursor: pointer; background: none; border: none; text-align: left; transition: background .1s; }
        .company-search-add:hover { background: #f0fafa; }
        .tier-badge { font-size: 9px; font-weight: 600; letter-spacing: .04em; padding: 1px 5px; border-radius: 3px; text-transform: uppercase; flex-shrink: 0; }
        .tier-badge.arco { background: rgba(1,109,117,.1); color: #016D75; }
        .tier-badge.google { background: rgba(66,133,244,.1); color: #4285F4; }
        .company-search-divider { height: 1px; background: #e8e8e6; margin: 4px 0; }

        /* ── Tier badges ── */

        /* ── Photo edit grid ── */
        .photo-edit-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
        @media (max-width: 768px) {
          /* 2 per row on mobile — 3-up made each tile too small to
             fit the room-picker pills legibly. */
          .photo-edit-grid { grid-template-columns: repeat(2, 1fr); gap: 8px; }
        }
        .photo-edit-thumb { position: relative; aspect-ratio: 4/3; overflow: hidden; background: #f0f0ee; }
        .photo-edit-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }

        /* Delete button — top right */
        .photo-del-btn { position: absolute; top: 8px; right: 8px; width: 30px; height: 30px; border-radius: var(--radius-sm); display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.45); color: #fff; border: 1px solid rgba(255,255,255,.2); cursor: pointer; opacity: 0; transition: opacity .15s, background .12s; z-index: 2; }
        .photo-edit-thumb:hover .photo-del-btn { opacity: 1; }
        .photo-del-btn:hover { background: rgba(210,40,40,.75) !important; border-color: transparent !important; }

        /* Select checkbox — top left, mirroring the delete button.
           Appears on hover like that one does, but a CHECKED box stays
           visible: a selection you cannot see while the pointer is
           elsewhere is a selection you will delete by accident. */
        .photo-select-box { position: absolute; top: 8px; left: 8px; width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; cursor: pointer; opacity: 0; transition: opacity .15s; z-index: 3; }
        .photo-edit-thumb:hover .photo-select-box { opacity: 1; }
        .photo-select-box:has(input:checked) { opacity: 1; }
        .photo-select-box input { position: absolute; opacity: 0; width: 0; height: 0; }
        .photo-select-box span { width: 18px; height: 18px; border-radius: 4px; background: rgba(0,0,0,.45); border: 1px solid rgba(255,255,255,.55); transition: background .12s, border-color .12s; }
        .photo-select-box input:focus-visible + span { outline: 2px solid #fff; outline-offset: 2px; }
        .photo-select-box input:checked + span { background: #016D75; border-color: #016D75; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'><path d='M2.5 6.2l2.4 2.4 4.6-5' fill='none' stroke='white' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>"); background-size: 14px; background-position: center; background-repeat: no-repeat; }
        /* The whole tile reads as picked, not just the corner. */
        .photo-edit-thumb:has(.photo-select-box input:checked) { outline: 2px solid #016D75; outline-offset: -2px; }
        /* COVER-badge — twee standen, want hij dient twee dingen.

           IN RUST neemt hij exact de plek van het selectievakje in:
           14px van links en van boven. Dat is waar het zichtbare
           blokje van 18px uitkomt — het klikvlak begint op 8px en is
           30px breed, dus het blokje zelf zit 6px naar binnen. Gelijke
           marges dus, en de hoek ziet er hetzelfde uit of je nu de
           badge of het vakje ziet.

           ZODRA HET VAKJE VERSCHIJNT — bij hover of selectie, en dat
           zijn dezelfde twee regels als hieronder — schuift hij opzij.
           Alleen horizontaal: op 14px staat hij al gelijk met de
           bovenrand van het blokje, dus er valt verticaal niets te
           verspringen. 42px laat het klikvlak van 30px heel.

           pointer-events: none, anders vangt de badge de klik die
           sinds kort de foto aan- of uitvinkt. */
        .photo-cover-badge { position: absolute; left: 14px; top: 14px; z-index: 2; pointer-events: none; transition: left .15s; }
        .photo-cover-badge span { display: block; background: #016D75; color: #fff; font-size: 9px; font-weight: 600; padding: 2px 6px; border-radius: 3px; text-transform: uppercase; letter-spacing: .04em; line-height: 1.4; }
        .photo-edit-thumb:hover .photo-cover-badge,
        .photo-edit-thumb:has(.photo-select-box input:checked) .photo-cover-badge { left: 42px; }

        /* Reorder arrows — bottom center, visible on hover */
        .photo-reorder-arrows { position: absolute; bottom: 8px; left: 50%; transform: translateX(-50%); display: flex; gap: 4px; opacity: 0; transition: opacity .15s; z-index: 3; }
        .photo-edit-thumb:hover .photo-reorder-arrows { opacity: 1; }
        .photo-edit-thumb.is-dragging { cursor: grabbing; }
        /* Touch devices have no hover: keep the arrows visible so
           reordering stays discoverable next to long-press drag. */
        @media (hover: none) {
          .photo-reorder-arrows { opacity: 1; }
          /* Tap = hover: the tapped row shows its trash and the same
             outline hover gives on desktop, instead of every row
             carrying a trash permanently. */
          .credits-rows .credit-card-edit.is-active .card-del { opacity: 1; }
          .credits-rows .credit-card-edit.is-active::before { border-color: #1c1c1a; }
        }
        .photo-reorder-btn { width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.55); color: #fff; border: 1px solid rgba(255,255,255,.25); cursor: pointer; transition: background .12s; }
        .photo-reorder-btn:hover { background: rgba(0,0,0,.75); }

        /* Delete confirmation overlay */
        .photo-del-confirm { position: absolute; inset: 0; background: rgba(0,0,0,.7); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; z-index: 10; }
        .photo-del-confirm p { color: #fff; font-size: 13px; font-weight: 500; margin: 0; }
        .photo-del-confirm-btns { display: flex; gap: 8px; }
        .photo-del-yes { padding: 6px 18px; background: #d42828; color: #fff; border-radius: var(--radius-sm); font-size: 12px; font-weight: 500; border: none; cursor: pointer; transition: background .12s; }
        .photo-del-yes:hover { background: #b91c1c; }
        .photo-del-no { padding: 6px 18px; background: rgba(255,255,255,.15); color: #fff; border-radius: var(--radius-sm); font-size: 12px; border: 1px solid rgba(255,255,255,.3); cursor: pointer; transition: background .12s; }
        .photo-del-no:hover { background: rgba(255,255,255,.25); }

        /* Room bar — bottom gradient */
        .photo-room-bar { position: absolute; bottom: 0; left: 0; right: 0; padding: 28px 10px 10px; background: linear-gradient(to top, rgba(0,0,0,.58) 0%, transparent 100%); opacity: 0; transition: opacity .16s; pointer-events: none; z-index: 2; }
        .photo-edit-thumb:hover .photo-room-bar { opacity: 1; pointer-events: auto; }
        .photo-room-trigger { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; color: rgba(255,255,255,.92); background: none; border: none; cursor: pointer; padding: 2px 4px; border-radius: 3px; white-space: nowrap; transition: background .12s; }
        .photo-room-trigger:hover { background: rgba(255,255,255,.14); }
        /* Ruimtekiezer voor een SELECTIE — een echt menu onder de knop.
           De overlay hieronder is van de tegel: die vult een tegel en
           leunt op diens relatieve positionering, en op de selectiebalk
           zou hij over de hero landen. Lichte stijl, want hij staat op
           wit en niet over een foto. */
        .bulk-space-menu { position: absolute; top: calc(100% + 6px); right: 0; z-index: 41; min-width: 160px; max-height: 320px; overflow-y: auto; padding: 4px; background: #fff; border: 1px solid var(--arco-rule, #e5e5e4); border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.10); display: flex; flex-direction: column; }
        .bulk-space-item { padding: 7px 10px; font-size: 12px; text-align: left; color: #1c1c1a; background: none; border: none; border-radius: 5px; cursor: pointer; white-space: nowrap; }
        .bulk-space-item:hover { background: #f5f5f4; }
        /* Space picker overlay */
        .photo-space-overlay { position: absolute; inset: 0; background: rgba(0,0,0,.72); display: flex; align-items: center; justify-content: center; z-index: 10; cursor: pointer; overflow-y: auto; }
        .photo-space-pills { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; padding: 16px; max-width: 90%; }
        .photo-space-pill { padding: 5px 13px; font-size: 12px; font-weight: 400; color: rgba(255,255,255,.88); background: rgba(255,255,255,.13); border: 1px solid rgba(255,255,255,.22); border-radius: 100px; cursor: pointer; transition: all .12s; white-space: nowrap; }
        .photo-space-pill:hover { background: rgba(255,255,255,.22); border-color: rgba(255,255,255,.4); color: #fff; }
        .photo-space-pill.active { background: #fff; color: #1c1c1a; border-color: #fff; }
        /* Shrink pills on mobile so all ~11 rooms fit inside a
           half-viewport-wide tile without clipping. */
        @media (max-width: 768px) {
          .photo-space-pills { gap: 4px; padding: 8px; max-width: 100%; }
          .photo-space-pill { padding: 3px 8px; font-size: 10.5px; letter-spacing: -0.005em; }
        }

        .photo-add-tile { display: flex; flex-direction: column; align-items: center; justify-content: center; aspect-ratio: 4/3; border: 1px dashed #d4d4d2; cursor: pointer; transition: border-color .15s, background .15s; }
        .photo-add-tile:hover { border-color: #016D75; background: rgba(1,109,117,.03); }

        /* City lookup dropdown */
        .ccm-dropdown { border: 1px solid #e8e8e6; border-radius: 3px; box-shadow: 0 8px 28px rgba(0,0,0,.14); max-height: 280px; overflow-y: auto; padding: 4px 0; background: #fff; }
        .ccm-row { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 9px 14px; font-size: 13px; font-weight: 300; color: #1c1c1a; cursor: pointer; gap: 8px; transition: background .1s; background: none; border: none; text-align: left; }
        .ccm-row:hover { background: #f5f5f3; }
      `}</style>

      {/* Carry the owner company on the nav links so an admin (no
          professional profile of their own) lands on THIS company's
          listings/company pages instead of "No professional profile". */}
      <Header navLinks={[
        { href: projectOwnerInvite?.companyId ? `/dashboard/listings?company_id=${projectOwnerInvite.companyId}` : "/dashboard/listings", label: tNav("listings") },
        { href: projectOwnerInvite?.companyId ? `/dashboard/company?company_id=${projectOwnerInvite.companyId}` : "/dashboard/company", label: tNav("company") },
        { href: projectOwnerInvite?.companyId ? `/dashboard/team?company_id=${projectOwnerInvite.companyId}` : "/dashboard/team", label: tNav("team") },
        { href: "/dashboard/inbox", label: tNav("inbox") },
        { href: "/dashboard/subscription", label: tNav("subscription") },
      ]} />

      <div>

        {/* ── Hero ──────────────────────────────────────────────── */}
        <section className="hero-max-width project-hero-frame" style={{
          // Zelfde hero als de projectpagina (.project-hero-frame): de
          // hoogte volgt de breedte (2 : 1), begrensd door de schermhoogte.
          position: "relative", width: "100%",
          overflow: "hidden", background: "#111",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          {coverPhotoUrl ? (
            <>
              <img
                src={coverPhotoUrl}
                alt={t("cover_alt")}
                onClick={coverPhoto && coverPhoto.url === coverPhotoUrl ? (e) => void pickCoverFocus(e) : undefined}
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: coverPhoto && coverPhoto.url === coverPhotoUrl ? focusPosition(coverFocus) : "center", cursor: coverPhoto && coverPhoto.url === coverPhotoUrl ? "crosshair" : undefined }}
              />
              <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.18)", pointerEvents: "none" }} />
              {coverPhoto && coverPhoto.url === coverPhotoUrl && (
                <span className="hero-focus-hint">{t("focus_hint")}</span>
              )}
              {/* Change cover button */}
              <button
                onClick={() => setShowCoverPicker(true)}
                className="hero-cover-btn"
                data-tour="project-cover"
              >
                <ImageIcon size={14} />
                {t("change_cover")}
              </button>

            </>
          ) : null}
        </section>

        {/* ── Cover photo picker popup ──────────────────────────── */}
        {showCoverPicker && (
          <div className="popup-overlay" onClick={() => setShowCoverPicker(false)}>
            <div className="popup-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 640 }}>
              <div className="popup-header">
                <h3 className="arco-section-title">{t("select_cover_photo")}</h3>
                <button type="button" className="popup-close" onClick={() => setShowCoverPicker(false)} aria-label={tActions("close")}>✕</button>
              </div>
              <p className="arco-body-text" style={{ marginBottom: 20 }}>
                {t("select_cover_description")}
              </p>
              <div style={{ overflowY: "auto", maxHeight: "60vh" }}>
                {/* Responsive grid: minmax(150px, 1fr) auto-fits 3
                     columns on the desktop popup (max-width 640) and
                     2 on a phone-width popup (~340–380px). No JS or
                     media query needed. */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
                  {uploadedPhotos.map(photo => {
                    const isCurrent = photo.url === coverPhotoUrl
                    return (
                      <button
                        key={photo.id}
                        onClick={() => { setCoverPhoto(photo.id); setShowCoverPicker(false) }}
                        style={{ position: "relative", aspectRatio: "4/3", overflow: "hidden", borderRadius: 6, border: isCurrent ? "2px solid #016D75" : "2px solid transparent", cursor: "pointer", background: "#f0f0ee", padding: 0, transition: "border-color .15s" }}
                      >
                        <img src={photo.url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                        {isCurrent && (
                          <span style={{ position: "absolute", top: 6, right: 6, background: "#016D75", borderRadius: "50%", width: 20, height: 20, display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 8l4 4 8-8" /></svg>
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Guided project-setup tour — only fires while the project is
             still a draft, and only once per project (localStorage flag).
             onStepChange opens the room selector on the first photo while
             the photo step is active, so the highlighted element does
             something interesting for the user to see rather than just
             sitting there. */}
        <CompanyEditTour
          companyId={projectId ?? ""}
          enabled={!!projectId && projectStatus === "draft"}
          namespace="project_edit.tour"
          storagePrefix="arco.project-edit-tour.seen."
          // Client-only page: resolve the account-level flag (ui_tour_seen)
          // asynchronously; the tour won't auto-start until it's known.
          //
          // ONE FLAG PER PERSON, NOT PER PROJECT. The key used to carry
          // the project id, so every new project was a project the
          // reader had never been shown around — and the tour ran again.
          // Across 23 users that made 172 flags: the average person sat
          // through this more than seven times. The tour teaches the
          // EDITOR, which does not change from one project to the next.
          //
          // Anyone who wants it back has "Rondleiding bekijken", which
          // sets forceRun and ignores the flag entirely.
          serverSeen={() => getTourSeen("project-edit")}
          onMarkSeen={() => { void markTourSeen("project-edit") }}
          forceRun={tourForceRun}
          steps={PROJECT_TOUR_STEPS}
          onStepChange={(idx) => {
            if (idx === PROJECT_TOUR_PHOTO_STEP) {
              const target = document.querySelector<HTMLElement>('[data-tour="project-photo-tile"]')
              const photoId = target?.dataset.photoId ?? null
              if (photoId) setPhotoMoveMenuId(photoId)
            } else {
              // Close the room selector when leaving the photo step or
              // ending the tour, but only if it's still open — otherwise
              // this would clobber user-initiated opens elsewhere.
              setPhotoMoveMenuId((prev) => (prev != null ? null : prev))
            }
          }}
        />

        {/* ── Sub-nav ────────────────────────────────────────────── */}
        <EditSubNav
          statusIndicatorClass={statusIndicatorClass}
          currentStatusLabel={currentStatusLabel}
          editSaveStatus={editSaveStatus}
          detailsSaving={detailsSaving}
          locationSaving={locationSaving}
          onStatusClick={() => setShowStatusModal(true)}
          projectSlug={projectSlug}
          projectStatus={projectStatus}
          onSubmitForReview={handleShowSubmitReview}
          isSubmitting={isSubmittingForReview}
          adminPublish={adminPublishes}
          isAdminReview={isAdminReview && isAdmin}
          onApprove={handleAdminApprove}
          onReject={() => setShowRejectModal(true)}
          isApproving={isApproving}
        />

        {/* Tour replay — same treatment as the company edit page: a
            zero-height relative wrapper floats the teal link without
            shifting page flow. Unlike company edit, this wrapper's flow
            slot already sits below the sub-nav divider, so only a small
            offset is needed. Owners see it while the project is a draft,
            admins always. */}
        {(isAdmin || projectStatus === "draft") && (
          <div className="wrap" style={{ position: "relative", height: 0 }}>
            <button
              onClick={() => setTourForceRun((n) => n + 1)}
              className="arco-text-link arco-text-link--primary absolute right-5 md:right-[60px]"
              style={{ top: 12 }}
            >
              {t("tour_replay")}
            </button>
          </div>
        )}

        {/* ── Project header (editable title + description) ─────── */}
        <section
          id="details"
          className="edit-details-header"
          style={{ maxWidth: 800, margin: "0 auto", padding: "80px 24px 72px", textAlign: "center" }}
        >
          {/* Title */}
          <EditableTitle
            initialValue={detailsForm.projectTitle}
            onSave={handleTitleSave}
            editLabel={t("edit_badge")}
            placeholder={t("title_placeholder")}
          />

          {/* Architect attribution */}
          {projectOwnerInvite?.companyName && (
            <p className="architect-attribution" style={{ textAlign: "center", marginBottom: 24 }}>
              {t("by_attribution")}{' '}<span style={{ color: "var(--arco-black)", textDecoration: "none", borderBottom: "1px solid var(--arco-rule)", cursor: "default" }}>{projectOwnerInvite.companyName}</span>
            </p>
          )}

          {/* Description */}
          <div
            ref={descEcRef}
            className="ec"
            style={{ display: "block" }}
            data-submit-highlight={highlightMissingFields && !descriptionPlainText?.trim() ? "true" : undefined}
          >
            <span className="ec-badge">
              <span className="ec-ico">
                <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ display: "inline-block", flexShrink: 0 }}>
                  <path d="M11.5 1.5l3 3L5 14H2v-3z" />
                </svg>
              </span>
              <span className="ec-txt">{t("edit_badge")}</span>
            </span>
            <p
              ref={descEditRef}
              className="arco-body-text"
              contentEditable
              suppressContentEditableWarning
              onPaste={(e) => handlePlainTextPaste(e, { multiline: true })}
              onDrop={(e) => handlePlainTextDrop(e, { multiline: true })}
              onFocus={handleDescEditFocus}
              onBlur={handleDescEditBlur}
              onInput={() => {
                setDescCharCount(countWords(descEditRef.current?.textContent ?? ""))
              }}
              style={{ cursor: "text", minHeight: "1.7em", textAlign: "center", outline: "none" }}
              data-placeholder={t("description_placeholder")}
            >
              {descriptionPlainText || ""}
            </p>
            {/* Divider marking the public split: everything above shows
                immediately on the project page, everything below sits
                behind the "Lees meer" toggle. Because the split IS this
                boundary, no sentence can ever be cut mid-way. */}
            <div className="flex items-center justify-center" style={{ gap: 12, margin: "20px auto", maxWidth: 420 }}>
              <div style={{ flex: 1, height: 1, background: "#e5e5e4" }} />
              <span style={{ fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: "#a1a1a0", whiteSpace: "nowrap" }}>
                {t("body_divider")}
              </span>
              <div style={{ flex: 1, height: 1, background: "#e5e5e4" }} />
            </div>

            {/* Expanded body — same container, muted to distinguish it
                from the always-visible intro above the divider. */}
            <p
              className="arco-body-text"
              contentEditable
              suppressContentEditableWarning
              onPaste={(e) => handlePlainTextPaste(e, { multiline: true })}
              onDrop={(e) => handlePlainTextDrop(e, { multiline: true })}
              onFocus={() => setBodyEditing(true)}
              onInput={(e) => setBodyCharCount(countWords(e.currentTarget.textContent ?? ""))}
              onBlur={(e) => {
                setBodyEditing(false)
                const val = (e.currentTarget.textContent ?? "").trim()
                if (val === seoBodyText.trim()) return
                const currentIntro = descEditRef.current?.textContent?.trim() ?? descriptionPlainText
                const { intro, body } = rebalanceIntroBody(currentIntro + (val ? "\n\n" + val : ""))
                applyRebalanced(intro, body)
              }}
              style={{ cursor: "text", minHeight: "1.7em", textAlign: "center", outline: "none", whiteSpace: "pre-wrap", color: "#6b6b68" }}
              data-placeholder={t("body_placeholder")}
            >
              {seoBodyText || ""}
            </p>

            <div className="flex items-center justify-center" style={{ position: "relative", marginTop: 16 }}>
              <button
                type="button"
                className="ec-generate-link"
                onClick={(e) => { e.stopPropagation(); handleGenerateProjectDescription() }}
                disabled={generatingDesc}
                // .ec-generate-link ships margin-top:10px, which pushes the
                // button below the row box and leaves the absolutely-centered
                // counter sitting high. The row provides the spacing instead.
                style={{ marginTop: 0 }}
              >
                {generatingDesc ? (
                  <>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: "spin 1s linear infinite" }}>
                      <path d="M21 12a9 9 0 11-6.219-8.56" />
                    </svg>
                    {t("generating")}
                  </>
                ) : (
                  <>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9.937 15.5A2 2 0 008.5 14.063l-6.135-1.582a.5.5 0 010-.962L8.5 9.936A2 2 0 009.937 8.5l1.582-6.135a.5.5 0 01.963 0L14.063 8.5A2 2 0 0015.5 9.937l6.135 1.582a.5.5 0 010 .963L15.5 14.063a2 2 0 00-1.437 1.437l-1.582 6.135a.5.5 0 01-.963 0z" />
                    </svg>
                    {descriptionPlainText ? t("regenerate") : t("generate_with_ai")}
                  </>
                )}
              </button>
              {(descEditing || bodyEditing) && (
                <span className={`text-[11px] absolute right-0 top-1/2 -translate-y-1/2 ${descCharCount + bodyCharCount > 350 ? "text-red-500" : "text-[#a1a1a0]"}`}>
                  {t("word_count", { count: descCharCount + bodyCharCount, max: 350 })}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* ── Specs bar ──────────────────────────────────────────── */}
        <div className="wrap">
          <div className="edit-specs-bar" data-tour="project-details" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 32, padding: "32px 0", borderTop: "1px solid #e8e8e6", borderBottom: "1px solid #e8e8e6" }}>

          {/* Plek — alleen bij public: de naam van het hotel, restaurant,
              de winkel of het kantoor (migratie 390). Label volgt het type. */}
          {projectSector === "public" && (
          <div
            className={`spec-item-edit${editingSpecBar === "venue" ? " editing" : ""}`}
            onClick={() => editingSpecBar !== "venue" && setEditingSpecBar("venue")}
          >
            <span className="ec-badge">
              <span className="ec-ico"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M11.5 1.5l3 3L5 14H2v-3z" /></svg></span>
              <span className="ec-txt">{t("edit_badge")}</span>
            </span>
            <span className="arco-eyebrow spec-eyebrow" style={{ display: "block", marginBottom: 8 }}>{venueLabel(projectTypeName, locale)}</span>
            {editingSpecBar === "venue" ? (
              <div style={{ position: "relative" }} onClick={e => e.stopPropagation()}>
                <input
                  autoFocus
                  className="spec-inp"
                  value={venueQuery}
                  onChange={e => searchVenue(e.target.value)}
                  placeholder={locale === "nl" ? "Zoek op naam…" : "Search by name…"}
                  onKeyDown={e => {
                    if (e.key === "Escape") { setVenueQuery(""); setVenueResults([]); setEditingSpecBar(null) }
                    if (e.key === "Enter") { e.preventDefault(); saveVenueText(venueQuery) }
                  }}
                  onBlur={() => {
                    setTimeout(() => { setVenueQuery(""); setVenueResults([]); setEditingSpecBar(prev => prev === "venue" ? null : prev) }, 150)
                  }}
                />
                {venueQuery.trim().length >= 2 && (
                  <div className="ccm-dropdown" style={{ position: "absolute", left: 0, right: 0, top: "100%", marginTop: 4, zIndex: 20, minWidth: 260 }}>
                    {venueResults.map(r => (
                      <button key={r.placeId} type="button" className="ccm-row" onMouseDown={e => { e.preventDefault(); handleSelectVenue(r.placeId, r.name) }}>
                        <span className="truncate">
                          <span style={{ fontWeight: 400 }}>{r.name}</span>
                          {r.city && <span style={{ color: "#a1a1a0", marginLeft: 4 }}>{r.city}</span>}
                        </span>
                      </button>
                    ))}
                    {isVenueSearching && <div className="ccm-row" style={{ color: "#a1a1a0", cursor: "default" }}>{tSpecs("searching")}</div>}
                    {/* Niet op Google: de getypte naam als vrije tekst. */}
                    <button type="button" className="ccm-row" onMouseDown={e => { e.preventDefault(); saveVenueText(venueQuery) }}>
                      <span className="truncate" style={{ color: "#6b6b68" }}>
                        {locale === "nl" ? `Gebruik "${venueQuery.trim()}"` : `Use "${venueQuery.trim()}"`}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="arco-card-title" style={{ color: venue.name ? undefined : "#b0b0ae" }}>
                {venue.name ? (
                  <span className="spec-value">
                    {venue.name}
                    <SpecClearButton
                      label={tSpecs("clear_aria")}
                      onClear={() => {
                        setVenue({ name: "", placeId: null, website: null })
                        void saveFieldDirect({ venue_name: null, venue_place_id: null, venue_website: null })
                      }}
                    />
                  </span>
                ) : (locale === "nl" ? "Naam toevoegen" : "Add name")}
              </div>
            )}
          </div>
          )}

          {/* Location */}
          <div
            className={`spec-item-edit${editingSpecBar === "location" ? " editing" : ""}`}
            data-submit-highlight={highlightMissingFields && !detailsForm.city?.trim() && !detailsForm.region?.trim() ? "true" : undefined}
            onClick={() => editingSpecBar !== "location" && setEditingSpecBar("location")}
          >
            <span className="ec-badge">
              <span className="ec-ico"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M11.5 1.5l3 3L5 14H2v-3z" /></svg></span>
              <span className="ec-txt">{t("edit_badge")}</span>
            </span>
            <span className="arco-eyebrow spec-eyebrow" style={{ display: "block", marginBottom: 8 }}>{tSpecs("location_label")}</span>
            {editingSpecBar === "location" ? (
              <div style={{ position: "relative" }} onClick={e => e.stopPropagation()}>
                <input
                  autoFocus
                  className="spec-inp"
                  value={cityQuery}
                  onChange={e => searchCity(e.target.value)}
                  placeholder={tSpecs("city_search_placeholder")}
                  onKeyDown={e => {
                    if (e.key === "Escape") { setCityQuery(""); setCityResults([]); setEditingSpecBar(null) }
                  }}
                  onBlur={() => {
                    // Delay to allow dropdown onMouseDown to fire first
                    setTimeout(() => { setCityQuery(""); setCityResults([]); setEditingSpecBar(prev => prev === "location" ? null : prev) }, 150)
                  }}
                />
                {cityQuery.trim().length >= 2 && (
                  <div className="ccm-dropdown" style={{ position: "absolute", left: 0, right: 0, top: "100%", marginTop: 4, zIndex: 20 }}>
                    {cityResults.map(r => (
                      <button
                        key={r.placeId}
                        type="button"
                        className="ccm-row"
                        onMouseDown={e => { e.preventDefault(); handleSelectCity(r.mainText, r.placeId, r.isProvince) }}
                      >
                        <span className="truncate">
                          <span style={{ fontWeight: 400 }}>{r.mainText}</span>
                          {r.secondaryText && <span style={{ color: "#a1a1a0", marginLeft: 4 }}>{r.secondaryText}</span>}
                        </span>
                      </button>
                    ))}
                    {isCitySearching && (
                      <div className="ccm-row" style={{ color: "#a1a1a0", cursor: "default" }}>{tSpecs("searching")}</div>
                    )}
                    {!isCitySearching && cityResults.length === 0 && (
                      <div className="ccm-row" style={{ color: "#a1a1a0", cursor: "default" }}>{tSpecs("no_results")}</div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="arco-card-title" style={{ color: locationDisplayValue ? undefined : "#b0b0ae" }}>
                {locationDisplayValue ? (
                  <span className="spec-value">
                    {locationDisplayValue}
                    <SpecClearButton
                      label={tSpecs("clear_aria")}
                      onClear={() => {
                        setDetailsForm(prev => ({ ...prev, city: "", region: "", address: "" }))
                        void saveFieldDirect({ location: null, address_city: null, address_region: null, address_formatted: null })
                      }}
                    />
                  </span>
                ) : tSpecs("add_location")}
              </div>
            )}
          </div>

          {/* Year */}
          <div
            className={`spec-item-edit${editingSpecBar === "year" ? " editing" : ""}`}
            onClick={() => editingSpecBar !== "year" && setEditingSpecBar("year")}
          >
            <span className="ec-badge">
              <span className="ec-ico"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M11.5 1.5l3 3L5 14H2v-3z" /></svg></span>
              <span className="ec-txt">{t("edit_badge")}</span>
            </span>
            <span className="arco-eyebrow spec-eyebrow" style={{ display: "block", marginBottom: 8 }}>{tSpecs("year_label")}</span>
            {editingSpecBar !== "year" && String(detailsForm.yearBuilt ?? "").trim() ? (
              <div className="arco-card-title">
                <span className="spec-value">
                  {detailsForm.yearBuilt}
                  <SpecClearButton
                    label={tSpecs("clear_aria")}
                    onClear={() => {
                      setDetailsForm(prev => ({ ...prev, yearBuilt: "" }))
                      saveSpecBarField("project_year", "")
                    }}
                  />
                </span>
              </div>
            ) : (
            <input
              type="number"
              className="spec-inp-inline"
              value={detailsForm.yearBuilt ?? ""}
              readOnly={editingSpecBar !== "year"}
              autoFocus={editingSpecBar === "year"}
              placeholder={tSpecs("add_year")}
              min={1800}
              max={new Date().getFullYear()}
              onChange={e => setDetailsForm(prev => ({ ...prev, yearBuilt: e.target.value }))}
              onBlur={e => {
                const v = e.target.value.trim()
                const parsed = parseInt(v, 10)
                const valid = !isNaN(parsed) && parsed >= 1800 && parsed <= new Date().getFullYear()
                setDetailsForm(prev => ({ ...prev, yearBuilt: v }))
                saveSpecBarField("project_year", valid ? String(parsed) : "")
              }}
              onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur() }}
              onClick={e => { if (editingSpecBar === "year") e.stopPropagation() }}
            />
            )}
          </div>

          {/* Project Type */}
          <div
            className={`spec-item-edit${editingSpecBar === "type" ? " editing" : ""}`}
            data-submit-highlight={highlightMissingFields && projectKind !== "partial" && !(detailsForm.category || detailsForm.projectType) ? "true" : undefined}
            style={{ position: "relative" }}
            onClick={() => editingSpecBar !== "type" && setEditingSpecBar("type")}
          >
            <span className="ec-badge">
              <span className="ec-ico"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M11.5 1.5l3 3L5 14H2v-3z" /></svg></span>
              <span className="ec-txt">{t("edit_badge")}</span>
            </span>
            <span className="arco-eyebrow spec-eyebrow" style={{ display: "block", marginBottom: 8 }}>{tSpecs("type_label")}</span>
            <div className="arco-card-title" style={{ color: projectTypeLabel ? undefined : "#b0b0ae" }}>
              {projectTypeLabel ? (
                <span className="spec-value">
                  {projectTypeLabel}
                  <SpecClearButton
                    label={tSpecs("clear_aria")}
                    onClear={() => {
                      setDetailsForm(prev => ({ ...prev, projectType: "", category: "", buildingType: "" }))
                      void saveFieldDirect({ project_type_category_id: null, building_type: null })
                    }}
                  />
                </span>
              ) : tSpecs("select_type")}
            </div>
            {editingSpecBar === "type" && (
              <>
                <div style={{ position: "fixed", inset: 0, zIndex: 10 }} onClick={e => { e.stopPropagation(); setEditingSpecBar(null) }} />
                <div className="dd-panel" style={{ maxHeight: 320, overflowY: "auto" }}>
                  {categoryOptions.map(cat => {
                    const subtypes = projectTypeOptionsByCategory[cat.value] ?? []
                    // Translate the raw English label from the DB to the
                    // current locale. translateCategoryName falls back to
                    // null when the slug isn't in our known set, so we
                    // keep the original DB string as a safety net.
                    const catLabel = translateCategoryName(cat.label, locale) ?? cat.label
                    return (
                      <div key={cat.value}>
                        {subtypes.length > 0 ? (
                          <>
                            <div className="dd-group-label">{catLabel}</div>
                            {subtypes.map(opt => {
                              const optLabel = translateCategoryName(opt.label, locale) ?? opt.label
                              return (
                                <div
                                  key={opt.value}
                                  className={`dd-row${opt.value === detailsForm.projectType ? " sel" : ""}`}
                                  onClick={e => {
                                    e.stopPropagation()
                                    setDetailsForm(prev => ({ ...prev, projectType: opt.value, category: cat.value }))
                                    setEditingSpecBar(null)
                                    void saveFieldDirect({ project_type_category_id: opt.value })
                                  }}
                                >
                                  <span>{optLabel}</span>
                                  {opt.value === detailsForm.projectType && <span className="dd-check">✓</span>}
                                </div>
                              )
                            })}
                          </>
                        ) : (
                          <div
                            className={`dd-row${cat.value === detailsForm.projectType ? " sel" : ""}`}
                            onClick={e => {
                              e.stopPropagation()
                              setDetailsForm(prev => ({ ...prev, projectType: cat.value, category: cat.value }))
                              setEditingSpecBar(null)
                              void saveFieldDirect({ project_type_category_id: cat.value })
                            }}
                          >
                            <span>{catLabel}</span>
                            {cat.value === detailsForm.projectType && <span className="dd-check">✓</span>}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {/* Sector — alleen voor admins: één actie om het project naar
                      de andere sector te zetten (wonen ↔ arco public). De types
                      hierboven volgen de sector, dus het type gaat leeg. */}
                  {reviewerIsAdmin && projectId && (() => {
                    const target = projectSector === "public" ? "residential" : "public"
                    return (
                      <div
                        className="dd-row"
                        style={{ borderTop: "1px solid #f0f0ee", marginTop: 4, color: "#6b6b68" }}
                        onClick={async (e) => {
                          e.stopPropagation()
                          const previous = projectSector
                          setProjectSector(target)
                          setDetailsForm(prev => ({ ...prev, projectType: "", category: "" }))
                          if (target === "public" && projectKind === "partial") { setProjectKind("project"); setPrimarySpaceId(null) }
                          const res = await setProjectSectorAction({ projectId, sector: target })
                          if (!res.success) { setProjectSector(previous); toast.error(res.error?.message ?? "Could not change the sector") }
                          else toast.success(target === "public" ? "Project is nu public" : "Project is nu residential")
                        }}
                      >
                        <span>{target === "public" ? "Maak public" : "Maak residential"}</span>
                        <span aria-hidden style={{ fontSize: 12 }}>⇄</span>
                      </div>
                    )
                  })()}
                </div>
              </>
            )}
          </div>

          {/* Scope */}
          <div
            className={`spec-item-edit${editingSpecBar === "scope" ? " editing" : ""}`}
            data-submit-highlight={highlightMissingFields && !specScope && !primarySpaceId ? "true" : undefined}
            style={{ position: "relative" }}
            onClick={() => editingSpecBar !== "scope" && setEditingSpecBar("scope")}
          >
            <span className="ec-badge">
              <span className="ec-ico"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M11.5 1.5l3 3L5 14H2v-3z" /></svg></span>
              <span className="ec-txt">{t("edit_badge")}</span>
            </span>
            <span className="arco-eyebrow spec-eyebrow" style={{ display: "block", marginBottom: 8 }}>{tSpecs("scope_label")}</span>
            <div className="arco-card-title" style={{ color: specScope || primarySpaceId ? undefined : "#b0b0ae" }}>
              {specScope || primarySpaceId ? (
                <span className="spec-value">
                  {primarySpaceId
                    ? (spaceLabelSingular(publishOptions.spaces.find((s) => s.id === primarySpaceId)?.slug ?? null, locale) ?? "…")
                    : (translateScopeInput(specScope, locale) || specScope)}
                  {/* Leegmaken laat het soort (project/deelproject) staan:
                      alleen een nieuwe keuze in het vak verandert dat. */}
                  <SpecClearButton
                    label={tSpecs("clear_aria")}
                    onClear={() => {
                      setSpecScope("")
                      setPrimarySpaceId(null)
                      void saveFieldDirect({ project_type: null, primary_space_id: null })
                    }}
                  />
                </span>
              ) : tSpecs("select_scope")}
            </div>
            {editingSpecBar === "scope" && (
              <>
                <div style={{ position: "fixed", inset: 0, zIndex: 10 }} onClick={e => { e.stopPropagation(); setEditingSpecBar(null) }} />
                <div className="dd-panel">
                  {(publishOptions.scopes || projectSector === "public") && (
                    <>
                      {publishOptions.spaces.length > 0 && projectSector !== "public" && <div className="dd-group-label">{tSpecs("scope_group_work")}</div>}
                      {SCOPE_OPTIONS.filter(opt => publishOptions.scopeSlugs.includes(opt.slug)).map(opt => (
                        <div
                          key={opt.slug}
                          className={`dd-row${opt.value === specScope ? " sel" : ""}`}
                          onClick={e => { e.stopPropagation(); saveScopeChoice({ scope: opt.value }) }}
                        >
                          <span>{translateScopeInput(opt.slug, locale) ?? opt.value}</span>
                          {opt.value === specScope && <span className="dd-check">✓</span>}
                        </div>
                      ))}
                    </>
                  )}
                  {/* Public kent geen ruimteprojecten. */}
                  {publishOptions.spaces.length > 0 && projectSector !== "public" && (
                    <>
                      {publishOptions.scopes && <div className="dd-group-label">{tSpecs("scope_group_space")}</div>}
                      {publishOptions.spaces.map(sp => (
                        <div
                          key={sp.id}
                          className={`dd-row${sp.id === primarySpaceId ? " sel" : ""}`}
                          onClick={e => { e.stopPropagation(); saveScopeChoice({ spaceId: sp.id }) }}
                        >
                          <span>{spaceLabelSingular(sp.slug, locale)}</span>
                          {sp.id === primarySpaceId && <span className="dd-check">✓</span>}
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Style */}
          <div
            className={`spec-item-edit${editingSpecBar === "style" ? " editing" : ""}`}
            data-submit-highlight={highlightMissingFields && projectKind !== "partial" && !detailsForm.projectStyle ? "true" : undefined}
            style={{ position: "relative" }}
            onClick={() => editingSpecBar !== "style" && setEditingSpecBar("style")}
          >
            <span className="ec-badge">
              <span className="ec-ico"><svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M11.5 1.5l3 3L5 14H2v-3z" /></svg></span>
              <span className="ec-txt">{t("edit_badge")}</span>
            </span>
            <span className="arco-eyebrow spec-eyebrow" style={{ display: "block", marginBottom: 8 }}>{tSpecs("style_label")}</span>
            <div className="arco-card-title" style={{ color: styleLabel ? undefined : "#b0b0ae" }}>
              {styleLabel ? (
                <span className="spec-value">
                  {styleLabel}
                  <SpecClearButton
                    label={tSpecs("clear_aria")}
                    onClear={() => {
                      setDetailsForm(prev => ({ ...prev, projectStyle: "" }))
                      void saveFieldDirect({ style_preferences: null })
                    }}
                  />
                </span>
              ) : tSpecs("select_style")}
            </div>
            {editingSpecBar === "style" && (
              <>
                <div style={{ position: "fixed", inset: 0, zIndex: 10 }} onClick={e => { e.stopPropagation(); setEditingSpecBar(null) }} />
                <div className="dd-panel">
                  {sortedProjectStyleOptions.map(opt => (
                    <div
                      key={opt.value}
                      className={`dd-row${opt.value === detailsForm.projectStyle ? " sel" : ""}`}
                      onClick={e => { e.stopPropagation(); setDetailsForm(prev => ({ ...prev, projectStyle: opt.value })); setEditingSpecBar(null); void saveFieldDirect({ style_preferences: opt.value ? [opt.value] : null }) }}
                    >
                      <span>{translateProjectStyle(opt.label, locale) ?? opt.label}</span>
                      {opt.value === detailsForm.projectStyle && <span className="dd-check">✓</span>}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Photographer */}
          {projectId && <PhotographerSpecCell projectId={projectId} />}

          </div>
        </div>

        {/* ── Photos ────────────────────────────────────────────────── */}
        <section id="photos" data-tour="project-photos" className="wrap" style={{ paddingTop: 72, paddingBottom: 0 }}>
          <div style={{ marginBottom: 28, display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <div>
              <h2 className="arco-section-title">{tPhoto("title")}</h2>
              <p className="arco-body-text" style={{ marginTop: 6 }}>{tPhoto("description")}</p>
            </div>
            {/* Productherkenning, alleen admins: één knop die meegroeit met
                de stand — starten, voortgang, beoordelen, bekijken. */}
            {showDetections && detectionProgress && (
              detectionProgress.busy ? (
                <button type="button" className="btn-primary shrink-0" disabled style={{ fontVariantNumeric: "tabular-nums" }}>
                  {detectionProgress.pct}% geanalyseerd
                </button>
              ) : detectionProgress.unstarted > 0 && reviewerIsAdmin ? (
                <button type="button" className="btn-primary shrink-0 gap-1.5" disabled={isRequestingDetections} onClick={() => void requestDetections(false)}>
                  <ScanSearch size={14} />
                  Producten herkennen
                </button>
              ) : detectionStatus!.toReview > 0 ? (
                <button type="button" className="btn-primary shrink-0 gap-1.5" onClick={() => openReview()}>
                  <ScanSearch size={14} />
                  {detectionStatus!.toReview} beoordelen
                </button>
              ) : detections.length > 0 ? (
                <button type="button" className="btn-tertiary shrink-0" onClick={() => openReview()}>
                  Producten bekijken
                </button>
              ) : null
            )}
          </div>
          {renderPhotoTourSection()}
          {showDetections && reviewAt && (
            <DetectionReview
              photos={uploadedPhotos}
              detections={detections}
              initial={reviewAt}
              onClose={() => setReviewAt(null)}
              onChanged={loadDetections}
              onRedetect={() => { setReviewAt(null); void requestDetections(true) }}
              viewerIsAdmin={reviewerIsAdmin}
            />
          )}
        </section>

        {/* ── Professionals ─────────────────────────────────────────── */}
        <section id="professionals" className="wrap" style={{ paddingTop: 72, paddingBottom: 120 }}>
          <div style={{ marginBottom: 40, display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <div>
              <h2 className="arco-section-title">{tTeam("title")}</h2>
              <p className="arco-body-text" style={{ marginTop: 6, maxWidth: 600 }}>
                {tTeam("description")}
              </p>
            </div>
            {/* Same action as the dashed row at the bottom of the list —
                always in view when the list grows long. */}
            <button
              type="button"
              onClick={() => {
                if (draftCard) return
                setDraftCard({ serviceIds: [], serviceName: "", companyName: "", companyLogo: null, email: "" })
                if (CREDITS_ADD_FLOW === "dialog") {
                  companySearchActive.current = false
                  setCompanySearchQuery("")
                  setCompanySearchResults([])
                  setGoogleResults([])
                  setDialogArcoCompany(null)
                  setDialogEmailPrefix("")
                }
              }}
              disabled={Boolean(draftCard)}
              className="btn-primary shrink-0 gap-1.5"
              data-tour="project-professionals"
            >
              <Plus size={14} />
              {tTeam("add_professional")}
            </button>
          </div>

          {professionalsError && (
            <div style={{ background: "#fffbeb", border: "1px solid #fcd34d", color: "#92400e", borderRadius: 4, padding: "10px 14px", marginBottom: 20, fontSize: 13 }}>
              {professionalsError}
            </div>
          )}

          <div className={CREDITS_EDIT_LAYOUT === "rows" ? "credits-grid credits-rows" : "credits-grid"}>
            {CREDITS_EDIT_LAYOUT === "rows" && (
              <div className="credits-rows-head" aria-hidden>
                <span className="credits-rows-head-icon" />
                <span className="arco-eyebrow" style={{ flex: "1 1 auto", minWidth: 0 }}>{tTeam("col_company")}</span>
                <span className="arco-eyebrow" style={{ flex: "0 0 190px" }}>{tTeam("col_service")}</span>
                <span className="arco-eyebrow" style={{ flex: "0 0 250px" }}>{tTeam("col_contact")}</span>
                <span className="arco-eyebrow" style={{ flex: "0 0 130px" }}>{tTeam("col_status")}</span>
              </div>
            )}
            {flatInvites.map(inv => {
              const initials = inv.companyName
                ? (inv.companyName.split(" ").filter(Boolean).length >= 2
                    ? inv.companyName.split(" ").filter(Boolean).slice(0, 2).map((w: string) => w[0]).join("")
                    : inv.companyName.substring(0, 2))
                : inv.serviceName.substring(0, 2)
              const isEditingService = editingInviteField?.inviteId === inv.id && editingInviteField.field === "service"
              const isEditingCompany = editingInviteField?.inviteId === inv.id && editingInviteField.field === "company"
              const isEditingEmail   = editingInviteField?.inviteId === inv.id && editingInviteField.field === "email"
              const isConfirmingDelete = confirmDeleteInviteId === inv.id
              // Owner card: service dropdown uses company's services; non-owner uses all project services
              // Owner → owner company services; Arco company with services → that company's services; otherwise → all
              const serviceDropdownOptions = (inv.isOwner
                ? ownerCompanyServices
                : (inv.companyId && inviteCompanyServices[inv.companyId]?.length)
                  ? inviteCompanyServices[inv.companyId]
                  : professionalServices
              // Photographers are credited through their own cell on the
              // photos tab, so they are never a service to pick here.
              ).filter((svc) => ((svc as { slug?: string | null }).slug ?? "") !== "photographer")
              return (
                <div
                  key={inv.id}
                  className={`credit-card-edit${activeCreditId === inv.id ? " is-active" : ""}`}
                  style={{ overflow: isConfirmingDelete ? "visible" : undefined }}
                  onClick={() => {
                    const touch = typeof window !== "undefined" && window.matchMedia?.("(hover: none)").matches
                    if (touch) {
                      if (!inv.isOwner) setActiveCreditId(prev => (prev === inv.id ? null : inv.id))
                      return
                    }
                    if (!inv.isOwner && inv.status === "invited" && !inv.isListedCompany && !isEditingCompany && !isEditingService && !isEditingEmail) {
                      setEditingInviteField({ inviteId: inv.id, field: "email" })
                    }
                  }}
                >
                  <span className="ec-badge">
                    <span className="ec-ico"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 3a2.83 2.83 0 114 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></span>
                    <span className="ec-txt">{t("edit_badge")}</span>
                  </span>
                  {/* Delete button — only for non-owner cards */}
                  {!inv.isOwner && (
                    <button
                      className="card-del"
                      onClick={e => { e.stopPropagation(); setConfirmDeleteInviteId(inv.id) }}
                      aria-label={tTeam("remove_aria")}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}

                  {/* Delete confirmation overlay */}
                  {isConfirmingDelete && (
                    <div className="card-del-confirm">
                      <p>{tTeam("delete_prompt")}</p>
                      <div className="photo-del-confirm-btns">
                        <button className="photo-del-yes" onClick={e => { e.stopPropagation(); setConfirmDeleteInviteId(null); void handleDeleteInvite(inv) }}>{tActions("delete")}</button>
                        <button className="photo-del-no" onClick={e => { e.stopPropagation(); setConfirmDeleteInviteId(null) }}>{tActions("cancel")}</button>
                      </div>
                    </div>
                  )}

                  {/* Service type — clickable dropdown */}
                  <div className="credit-slot-service" style={{ position: "relative", marginBottom: 16 }}>
                    <span
                      className="arco-eyebrow editable-hint"
                      style={{ display: "inline", cursor: "pointer", paddingBottom: 1, color: isEditingService || inv.serviceIds.length === 0 ? "#016D75" : undefined }}
                      onClick={e => { e.stopPropagation(); setEditingInviteField({ inviteId: inv.id, field: "service" }) }}
                    >
                      {inv.serviceName}
                      <Pencil className="credit-edit-pencil" size={11} />
                    </span>
                    {isEditingService && (() => {
                      const groups: { label: string; items: typeof serviceDropdownOptions }[] = []
                      const seen = new Set<string>()
                      for (const s of serviceDropdownOptions) {
                        const label = (s as any).parentName ?? "Other"
                        if (!seen.has(label)) { seen.add(label); groups.push({ label, items: [] }) }
                        groups.find(g => g.label === label)!.items.push(s)
                      }
                      return (
                        <>
                          <div className="service-menu-overlay" onClick={() => setEditingInviteField(null)} />
                          <div className="service-menu">
                            {groups.map((g, gi) => (
                              <div key={g.label}>
                                {gi > 0 && <div className="company-search-divider" />}
                                <div className="service-group-label">{translateProfessionalService(g.label, locale) ?? g.label}</div>
                                {g.items.map(s => {
                                  const isSelected = inv.serviceIds.includes(s.id)
                                  const atMax = !isSelected && inv.serviceIds.length >= 3
                                  return (
                                  <button
                                    key={s.id}
                                    className={`filter-dropdown-option service-opt${atMax ? " disabled" : ""}`}
                                    data-checked={isSelected}
                                    disabled={atMax}
                                    onClick={e => {
                                      e.stopPropagation()
                                      if (isSelected) {
                                        // Remove service from array
                                        const newIds = inv.serviceIds.filter(sid => sid !== s.id)
                                        if (newIds.length === 0) {
                                          toast.error(tToast("min_one_service"))
                                          return
                                        }
                                        void supabase.from("project_professionals").update({ invited_service_category_ids: newIds } as any).eq("id", inv.id).then(() => refreshProfessionalSection())
                                      } else {
                                        if (inv.serviceIds.length >= 3) {
                                          toast.error(tToast("max_three_services"))
                                          return
                                        }
                                        void supabase.from("project_professionals").update({ invited_service_category_ids: [...inv.serviceIds, s.id] } as any).eq("id", inv.id).then(() => refreshProfessionalSection())
                                      }
                                      // Deliberately still open: up to
                                      // three services go on one credit,
                                      // and closing after each pick made
                                      // the second one a second trip.
                                    }}
                                  >
                                    <div className="filter-dropdown-option-left">
                                      <div className="filter-checkbox">{isSelected && (
                                        <svg width="9" height="9" viewBox="0 0 9 9" fill="none"><path d="M1.5 4.5l2 2L7.5 2" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                      )}</div>
                                      <span className="filter-dropdown-label">{translateProfessionalService((s as any).slug ?? s.name, locale) ?? s.name}</span>
                                    </div>
                                  </button>
                                  )
                                })}
                              </div>
                            ))}
                          </div>
                        </>
                      )
                    })()}
                  </div>

                  {/* Icon — logo, else the service icon (gated per
                      service), else initials. */}
                  <div className="credit-icon">
                    {inv.companyLogo ? (
                      <LogoFill src={inv.companyLogo} alt={inv.companyName ?? ""} />
                    ) : (() => {
                      // Initials of an unfamiliar company say nothing; the
                      // service mark at least says what they did here.
                      const opt = professionalServices.find(o => o.id === inv.serviceIds[0])
                      const ServiceIcon = resolveProfessionalServiceIcon(opt?.slug ?? opt?.name ?? null, opt?.parentName ?? null)
                      return <ServiceIcon className="credit-icon-service" style={{ width: 34, height: 34, strokeWidth: 0.75 }} />
                    })()}
                  </div>

                  {/* Company name — non-editable for owner, search input for others */}
                  <div className="credit-slot-name" style={{ position: "relative", width: "100%", marginBottom: 6 }}>
                    <h3
                      className="arco-label"
                      style={{
                        cursor: inv.isOwner || (CREDITS_ADD_FLOW === "dialog" && !CREDITS_ALLOW_COMPANY_CHANGE) ? undefined : "text",
                        color: !inv.isOwner && !inv.companyName && !isEditingCompany ? "#b0b0ae" : undefined,
                      }}
                      onClick={inv.isOwner ? undefined : (e => {
                        // Changing the company cascades into the service
                        // and the invite email, so it runs through the
                        // dialog rather than editing this field alone.
                        if (CREDITS_ADD_FLOW === "dialog") {
                          if (CREDITS_ALLOW_COMPANY_CHANGE) {
                            e.stopPropagation()
                            if (!draftCard) openChangeCreditDialog(inv)
                            return
                          }
                          // Nothing to edit here. On touch let the tap
                          // bubble so the row selects itself (tap = hover);
                          // on desktop keep swallowing it as before.
                          if (!window.matchMedia?.("(hover: none)").matches) e.stopPropagation()
                          return
                        }
                        e.stopPropagation()
                        if (!isEditingCompany) {
                          companySearchActive.current = false
                          selectAllOnMount.current = false
                          setCompanySearchQuery(inv.companyName ?? "")
                          setCompanySearchResults([])
                          setGoogleResults([])
                          setEditingInviteField({ inviteId: inv.id, field: "company" })
                        }
                      })}
                      onDoubleClick={inv.isOwner || CREDITS_ADD_FLOW === "dialog" ? undefined : (e => {
                        e.stopPropagation()
                        if (!isEditingCompany) {
                          companySearchActive.current = false
                          selectAllOnMount.current = true
                          setCompanySearchQuery(inv.companyName ?? "")
                          setCompanySearchResults([])
                          setGoogleResults([])
                          setEditingInviteField({ inviteId: inv.id, field: "company" })
                        }
                      })}
                    >
                      {inv.isOwner ? (
                        inv.companyName || t("your_company")
                      ) : isEditingCompany ? (
                        <>
                          <div style={{ position: "fixed", inset: 0, zIndex: 10 }} onClick={e => { e.stopPropagation(); setEditingInviteField(null); setCompanySearchQuery(""); setCompanySearchResults([]); setGoogleResults([]); companySearchActive.current = false }} />
                          <input
                            ref={el => {
                              if (el && selectAllOnMount.current) {
                                selectAllOnMount.current = false
                                requestAnimationFrame(() => el.select())
                              }
                            }}
                            autoFocus
                            className="card-field-inp"
                            style={{ fontSize: "inherit", fontWeight: "inherit", lineHeight: "inherit" }}
                            value={companySearchQuery}
                            onChange={e => { companySearchActive.current = true; searchCompanies(e.target.value) }}
                            placeholder={tTeam("company_search_placeholder")}
                            onClick={e => e.stopPropagation()}
                          />
                          {companySearchActive.current && (companySearchResults.length > 0 || googleResults.length > 0 || companySearchQuery.trim().length >= 2) && (
                            <div className="company-search-menu">
                              {companySearchResults.map(c => (
                                <button
                                  key={c.id}
                                  className={`company-search-row${c.id === inv.companyId ? " sel" : ""}`}
                                  onClick={e => {
                                    e.stopPropagation()
                                    if (c.owner_id || inv.email) {
                                      // Claimed company or card already has email — just link, no email prompt
                                      void saveInviteCompany(inv.id, c.id, c.email || inv.email)
                                    } else {
                                      // Unclaimed company + no email on card — show email field with domain prefill
                                      const domain = c.domain?.replace(/^https?:\/\//i, "").replace(/^www\./, "").split("/")[0] ?? null
                                      setPendingTier23({
                                        inviteId: inv.id,
                                        companyName: c.name,
                                        googlePlaceId: null,
                                        city: c.city,
                                        prefillEmail: domain ? `@${domain}` : null,
                                        website: null,
                                        domain,
                                        phone: null,
                                        fullAddress: null,
                                        country: null,
                                        stateRegion: null,
                                        editorialSummary: null,
                                        googleTypes: null,
                                      })
                                      // Link the company immediately
                                      void saveInviteCompany(inv.id, c.id, null)
                                      // Then show email field
                                      setEditingInviteField({ inviteId: inv.id, field: "email" })
                                      setCompanySearchQuery("")
                                      setCompanySearchResults([])
                                      setGoogleResults([])
                                    }
                                  }}
                                >
                                  <span>{c.name}{c.city ? ` · ${c.city}` : ""}</span>
                                  {/* Only claimed Arco accounts get the "On Arco"
                                      badge. Unclaimed (invited but not yet
                                      activated) rows render with no badge. */}
                                  {c.owner_id && (
                                    <span className="tier-badge arco">{tTeam("tier_on_arco")}</span>
                                  )}
                                </button>
                              ))}
                              {googleResults.length > 0 && companySearchResults.length > 0 && <div className="company-search-divider" />}
                              {googleResults.map(g => (
                                <button
                                  key={g.placeId}
                                  className="company-search-row"
                                  onClick={e => { e.stopPropagation(); handleSelectTier23Company(inv.id, g.name, g.placeId, g.city) }}
                                >
                                  <span>{g.name}{g.city ? ` · ${g.city}` : ""}</span>
                                </button>
                              ))}
                              {companySearchQuery.trim().length >= 2 && !isSearchingCompanies && !companySearchResults.some(c => c.name.toLowerCase() === companySearchQuery.trim().toLowerCase()) && (
                                <>
                                  {(companySearchResults.length > 0 || googleResults.length > 0) && <div className="company-search-divider" />}
                                  <div
                                    className="company-search-add"
                                    style={{ cursor: "default", opacity: 0.5 }}
                                    onClick={e => { e.stopPropagation(); toast.info(tTeam("manual_creation_unavailable")) }}
                                  >
                                    <Plus size={12} />
                                    <span>{tTeam("add_company_quoted", { name: companySearchQuery.trim() })}</span>
                                  </div>
                                </>
                              )}
                              {isSearchingCompanies && (
                                <div className="company-search-row" style={{ color: "#a1a1a0", cursor: "default" }}>{tSpecs("searching")}</div>
                              )}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="editable-hint">{inv.companyName || tTeam("company_name_placeholder")}</span>
                      )}
                    </h3>
                  </div>

                  {/* Email column — rows layout only. Hidden while one of
                      the email-editing states below renders its own field
                      in the same slot. Click opens the existing editor for
                      pending invites; owner/accepted emails are read-only. */}
                  {CREDITS_EDIT_LAYOUT === "rows"
                    && pendingTier23?.inviteId !== inv.id
                    && !(editingInviteField?.inviteId === inv.id && editingInviteField.field === "email")
                    && (
                    <p
                      className="credit-slot-email arco-card-subtitle"
                      style={{
                        cursor: !inv.isOwner && inv.status === "invited" && !inv.isListedCompany ? "pointer" : "default",
                      }}
                      onClick={!inv.isOwner && inv.status === "invited" && !inv.isListedCompany
                        ? (e => { e.stopPropagation(); setEditingInviteField({ inviteId: inv.id, field: "email" }) })
                        : undefined}
                      title={inv.ownerFullName ?? inv.email ?? undefined}
                    >
                      {(() => {
                        // The column answers "who hears about this credit":
                        //   project owner row  → You (whoever is editing
                        //     does so on the owner's behalf)
                        //   company on Arco    → the account holder's
                        //     first name (a person, not a guess)
                        //   otherwise          → the invite address, a
                        //     guess the publisher can correct
                        // "Jij" only when the viewer really is the
                        // publisher — an admin reviewing someone else's
                        // project needs the owner's name, not their own
                        // pronoun.
                        if (inv.isOwner && !isAdminReview) {
                          return <span className="credit-contact-known">{tTeam("contact_you")}</span>
                        }
                        if (inv.ownerFirstName) {
                          return <span className="credit-contact-known">{inv.ownerFirstName}</span>
                        }
                        if (!inv.email) return "—"
                        return (
                          <>
                            <span className="credit-email-local">{inv.email.split("@")[0]}</span>
                            {inv.email.includes("@") && (
                              <span className="credit-email-domain">@{inv.email.split("@").slice(1).join("@")}</span>
                            )}
                            {!inv.isOwner && inv.status === "invited" && !inv.isListedCompany && (
                              <Pencil className="credit-edit-pencil" size={11} />
                            )}
                          </>
                        )
                      })()}
                    </p>
                  )}

                  {/* Subtitle: status label or email input for pending invites */}
                  {pendingTier23?.inviteId === inv.id ? (
                    <p
                      className="arco-card-subtitle"
                      style={{ marginBottom: 0, cursor: "pointer", color: "#016D75" }}
                      onClick={e => { e.stopPropagation(); setEditingInviteField({ inviteId: inv.id, field: "email" }) }}
                    >
                      {isEditingEmail ? (
                        pendingTier23.domain ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 0 }}>
                            <input
                              autoFocus
                              className="email-prefix-inp"
                              // Scraped from the company site — remount via
                              // key so the async prefill lands in the field.
                              key={pendingTier23.prefillEmail?.startsWith("@") === false ? pendingTier23.prefillEmail : "empty"}
                              ref={el => { if (el) autoSizeInput(el) }}
                              defaultValue={pendingTier23.prefillEmail && !pendingTier23.prefillEmail.startsWith("@") ? pendingTier23.prefillEmail.split("@")[0] : ""}
                              onChange={e => autoSizeInput(e.target)}
                              onBlur={e => {
                                const name = e.target.value.trim()
                                if (name) void saveTier23Company(inv.id, `${name}@${pendingTier23.domain}`)
                              }}
                              onKeyDown={e => {
                                if (e.key === "Enter") {
                                  const name = (e.target as HTMLInputElement).value.trim()
                                  if (name) void saveTier23Company(inv.id, `${name}@${pendingTier23.domain}`)
                                }
                                if (e.key === "Escape") { setEditingInviteField(null); setPendingTier23(null) }
                              }}
                              placeholder={tTeam("name_placeholder")}
                              onClick={e => e.stopPropagation()}
                            />
                            <span style={{ color: "var(--arco-mid-grey)" }}>@{pendingTier23.domain}</span>
                          </span>
                        ) : (
                          <input
                            autoFocus
                            className="card-field-inp"
                            style={{ fontSize: "inherit", fontWeight: "inherit", lineHeight: "inherit", color: "inherit" }}
                            defaultValue=""
                            onBlur={e => void saveTier23Company(inv.id, e.target.value)}
                            onKeyDown={e => {
                              if (e.key === "Enter") void saveTier23Company(inv.id, (e.target as HTMLInputElement).value)
                              if (e.key === "Escape") { setEditingInviteField(null); setPendingTier23(null) }
                            }}
                            placeholder={tTeam("email_invite_placeholder")}
                            onClick={e => e.stopPropagation()}
                          />
                        )
                      ) : (
                        <span className="editable-hint">{pendingTier23.domain ? tTeam("email_invite_hint", { domain: pendingTier23.domain }) : tTeam("email_invite_placeholder")}</span>
                      )}
                    </p>
                  ) : isEditingEmail && !inv.isOwner && inv.status === "invited" && !inv.isListedCompany ? (
                    <p
                      className="arco-card-subtitle"
                      style={{ marginBottom: 0, color: "#016D75" }}
                    >
                      {(() => {
                        const emailParts = inv.email?.split("@") ?? []
                        const emailDomain = emailParts.length === 2 ? emailParts[1] : null
                        const emailPrefix = emailParts.length === 2 ? emailParts[0] : inv.email ?? ""
                        return emailDomain ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 0 }}>
                            <input
                              autoFocus
                              className="email-prefix-inp"
                              ref={el => { if (el) autoSizeInput(el) }}
                              defaultValue={emailPrefix}
                              onChange={e => autoSizeInput(e.target)}
                              onBlur={async e => {
                                const name = e.target.value.trim()
                                if (name && name !== emailPrefix) {
                                  const newEmail = `${name}@${emailDomain}`
                                  try {
                                    await supabase.from("project_professionals").update({ invited_email: newEmail }).eq("id", inv.id)
                                    await refreshProfessionalSection()
                                    toast.success(tToast("email_updated"))
                                  } catch { toast.error(tToast("email_update_failed")) }
                                }
                                setEditingInviteField(null)
                              }}
                              onKeyDown={async e => {
                                if (e.key === "Enter") {
                                  const name = (e.target as HTMLInputElement).value.trim()
                                  if (name && name !== emailPrefix) {
                                    const newEmail = `${name}@${emailDomain}`
                                    try {
                                      await supabase.from("project_professionals").update({ invited_email: newEmail }).eq("id", inv.id)
                                      await refreshProfessionalSection()
                                      toast.success("Email updated")
                                    } catch { toast.error("Failed to update email") }
                                  }
                                  setEditingInviteField(null)
                                }
                                if (e.key === "Escape") setEditingInviteField(null)
                              }}
                              placeholder={tTeam("name_placeholder")}
                              onClick={e => e.stopPropagation()}
                            />
                            <span style={{ color: "var(--arco-mid-grey)" }}>@{emailDomain}</span>
                          </span>
                        ) : (
                          <input
                            autoFocus
                            className="card-field-inp"
                            style={{ fontSize: "inherit", fontWeight: "inherit", lineHeight: "inherit", color: "inherit" }}
                            defaultValue={inv.email ?? ""}
                            onBlur={async e => {
                              const newEmail = e.target.value.trim()
                              if (newEmail && newEmail !== inv.email) {
                                try {
                                  await supabase.from("project_professionals").update({ invited_email: newEmail }).eq("id", inv.id)
                                  await refreshProfessionalSection()
                                  toast.success(tToast("email_updated"))
                                } catch { toast.error(tToast("email_update_failed")) }
                              }
                              setEditingInviteField(null)
                            }}
                            onKeyDown={async e => {
                              if (e.key === "Enter") {
                                const newEmail = (e.target as HTMLInputElement).value.trim()
                                if (newEmail && newEmail !== inv.email) {
                                  try {
                                    await supabase.from("project_professionals").update({ invited_email: newEmail }).eq("id", inv.id)
                                    await refreshProfessionalSection()
                                    toast.success(tToast("email_updated"))
                                  } catch { toast.error(tToast("email_update_failed")) }
                                }
                                setEditingInviteField(null)
                              }
                              if (e.key === "Escape") setEditingInviteField(null)
                            }}
                            placeholder={tTeam("email_placeholder")}
                            onClick={e => e.stopPropagation()}
                          />
                        )
                      })()}
                    </p>
                  ) : null}
                  {/* Status pill — in rows mode it stays visible while the
                      email editor is open (the editor lives in the email
                      column), so the row doesn't shift on click. Grid mode
                      keeps the old swap behavior. */}
                  {(CREDITS_EDIT_LAYOUT === "rows"
                    || !(pendingTier23?.inviteId === inv.id
                      || (isEditingEmail && !inv.isOwner && inv.status === "invited" && !inv.isListedCompany))) && (
                    <>
                      <div className="credit-slot-status flex items-center justify-center gap-1.5" style={{ marginTop: 4 }}>
                        <span className="status-pill">
                          {(() => {
                            // The owner's vocabulary, not the contributor's.
                            // From here the questions are whether someone
                            // answered and whether they are on the project;
                            // where a credit sits on the professional's OWN
                            // page is their business, so listed, live_on_page
                            // and unlisted all read as accepted.
                            //
                            // Every status ends somewhere: the old chain fell
                            // through to the raw enum, so a professional who
                            // left the project read as "removed", in English,
                            // in the middle of a Dutch table.
                            //
                            // An invitation is answered by accepting it or by
                            // leaving; declining is no longer offered anywhere
                            // and no row carries it. The enum value still
                            // exists, so it is folded in with the professionals
                            // who left rather than dropped — both mean the same
                            // thing to the owner, and neither may fall through
                            // to "accepted".
                            const isPublished = projectStatus === "published" || projectStatus === "completed"
                            const [dotClass, label] = inv.isOwner
                              ? (["owner", tTeam("status_owner")] as const)
                              // A project that is not live has sent nothing yet,
                              // so "invited" would be a promise we did not keep.
                              : inv.status === "invited" && !isPublished
                                ? (["pending", tTeam("status_pending")] as const)
                                : inv.status === "invited"
                                  ? (["invited", tTeam("status_invited")] as const)
                                  : inv.status === "removed" || inv.status === "rejected"
                                    ? (["removed", tTeam("status_removed")] as const)
                                    : (["featured", tTeam("status_accepted")] as const)
                            return <><span className={`status-pill-dot status-pill-dot--${dotClass}`} />{label}</>
                          })()}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )
            })}

            {/* Draft card — new professional being added. In dialog
                mode the same card renders as a centered popup / mobile
                bottom sheet over a backdrop. */}
            {draftCard && (
              <>
                {CREDITS_ADD_FLOW === "dialog" && (
                  <div
                    className="add-pro-overlay"
                    onClick={() => { setDraftCard(null); setPendingTier23(null); setEditingInviteField(null); setCompanySearchQuery(""); setCompanySearchResults([]); setGoogleResults([]); setDialogArcoCompany(null); setDialogEmailPrefix(""); setDialogEmailLoading(false); setEditingCreditId(null); setDialogHint(null) }}
                  />
                )}
              <div className={CREDITS_ADD_FLOW === "dialog" ? `credit-card-edit popup-card add-pro-modal${dialogCompanySelected ? " add-pro-has-company" : ""}` : "credit-card-edit"}>
                {CREDITS_ADD_FLOW === "dialog" && (
                  <>
                    {/* Header — grey band, exact create-company pattern */}
                    <div className="add-pro-modal-head" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "20px 28px", flexShrink: 0, textAlign: "left" }}>
                      <h3 className="arco-section-title" style={{ margin: 0, textAlign: "left" }}>{editingCreditId ? tTeam("change_professional") : tTeam("add_professional")}</h3>
                      <button
                        type="button"
                        className="popup-close"
                        aria-label={tActions("close")}
                        onClick={() => { setDraftCard(null); setPendingTier23(null); setEditingInviteField(null); setCompanySearchQuery(""); setCompanySearchResults([]); setGoogleResults([]); setDialogArcoCompany(null); setDialogEmailPrefix(""); setDialogEmailLoading(false); setEditingCreditId(null); setDialogHint(null) }}
                      >
                        ✕
                      </button>
                    </div>
                    {/* Company search — the same lookup the claim funnel
                        uses: a field, then the matches as rows with their
                        status and city. */}
                    {!dialogCompanySelected && (
                    <div className="add-pro-search" style={{ textAlign: "left", margin: "0 28px 28px" }}>
                      <CompanyLookup
                        label={tTeam("field_company")}
                        inputId="add-pro-company"
                        value={companySearchQuery}
                        autoFocus
                        disabled={dialogSaving}
                        placeholder={tTeam("company_search_placeholder")}
                        onChange={(v) => {
                          companySearchActive.current = true
                          if (dialogArcoCompany) setDialogArcoCompany(null)
                          if (pendingTier23) setPendingTier23(null)
                          searchCompanies(v)
                        }}
                        busyLabel={
                          companySearchActive.current && !dialogCompanySelected && isSearchingCompanies
                            ? tSpecs("searching")
                            : null
                        }
                        // Nothing matched: the typed name becomes the way
                        // out, as a link in the same quiet line the funnel
                        // uses for "not listed". The company is created on
                        // submit through the Google path minus the place
                        // id — same dedupe on domain and name, same
                        // unlisted-and-claimable state.
                        hint={
                          companySearchActive.current
                          && !dialogCompanySelected
                          && !isSearchingCompanies
                          && companySearchQuery.trim().length >= 2
                            ? tTeam.rich("add_company_manually", {
                                company: companySearchQuery.trim(),
                                add: (chunks) => (
                                  <button
                                    type="button"
                                    className="arco-text-link arco-text-link--primary arco-text-link--inline"
                                    onClick={() => {
                                      const name = companySearchQuery.trim()
                                      companySearchActive.current = false
                                      setDialogArcoCompany(null)
                                      setDialogEmailPrefix("")
                                      setDraftCard(d => d ? { ...d, companyName: name, companyId: undefined, companyLogo: null } : d)
                                      handleSelectTier23Company(dialogPendingKey, name, null, null)
                                    }}
                                  >
                                    {chunks}
                                  </button>
                                ),
                              })
                            : null
                        }
                        results={
                          companySearchActive.current && !dialogCompanySelected
                            ? [
                                ...companySearchResults.map((c) => ({
                                  key: `arco:${c.id}`,
                                  name: c.name,
                                  city: c.city ?? null,
                                  // Already managed by someone, or still free —
                                  // the one thing worth knowing before you press.
                                  badge: c.owner_id
                                    ? { label: tTeam("tier_on_arco"), tone: "on-arco" as const }
                                    : { label: tTeam("tier_claim"), tone: "claim" as const },
                                })),
                                ...googleResults.map((g, i) => ({
                                  key: `place:${g.placeId}`,
                                  name: g.name,
                                  city: g.city ?? null,
                                  separated: i === 0 && companySearchResults.length > 0,
                                })),
                              ]
                            : []
                        }
                        onSelect={(key) => {
                          if (key.startsWith("place:")) {
                            const g = googleResults.find((r) => `place:${r.placeId}` === key)
                            if (!g) return
                            companySearchActive.current = false
                            setDialogArcoCompany(null)
                            setDialogEmailPrefix("")
                            setDraftCard(d => d ? { ...d, companyName: g.name, companyLogo: null } : d)
                            setCompanySearchQuery(g.name)
                            handleSelectTier23Company(dialogPendingKey, g.name, g.placeId, g.city)
                            return
                          }
                          const c = companySearchResults.find((r) => `arco:${r.id}` === key)
                          if (!c) return
                          companySearchActive.current = false
                          setPendingTier23(null)
                          setDialogArcoCompany({
                            id: c.id, name: c.name, city: c.city ?? null,
                            logoUrl: (c as { logo_url?: string | null }).logo_url ?? null,
                            email: c.email ?? null, ownerId: c.owner_id ?? null,
                            domain: (c as { domain?: string | null }).domain ?? null,
                          })
                          setDraftCard(d => d ? { ...d, companyName: c.name, companyId: c.id, companyLogo: (c as { logo_url?: string | null }).logo_url ?? null } : d)
                          setDialogEmailPrefix(c.email?.includes("@") ? c.email.split("@")[0] : "")
                          setCompanySearchQuery(c.name)
                          void loadCompanyServices(c.id)
                          // No address on file → scrape the company site for
                          // one, same as the Places path. Skipped for
                          // free-mail domains, where there's no site to read.
                          const cDomain = ((c as { domain?: string | null }).domain ?? "")
                            .replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].toLowerCase()
                          if (!c.email && cDomain && !BLOCKED_EMAIL_DOMAINS.includes(cDomain)) {
                            setDialogEmailLoading(true)
                            fetch(`/api/scrape-email?domain=${encodeURIComponent(cDomain)}`)
                              .then(r => (r.ok ? r.json() : null))
                              .then(j => {
                                const found = typeof j?.email === "string" ? j.email : null
                                if (found) setDialogEmailPrefix(prev => prev.trim() ? prev : found.split("@")[0])
                              })
                              .catch(() => {})
                              .finally(() => setDialogEmailLoading(false))
                          }
                        }}
                      />
                    </div>

                    )}

                    {/* Selected company — summary card: icon, name, change
                        link; service + email follow as plain rows. */}
                    {dialogCompanySelected && (
                      <div className="add-pro-selected">
                        <div className="credit-icon">
                          {dialogArcoCompany?.logoUrl ? (
                            <LogoFill src={dialogArcoCompany.logoUrl} alt={dialogArcoCompany.name} />
                          ) : (
                            (() => {
                              // Service mark, matching the credit rows —
                              // the staged service if one is chosen, else
                              // the company's own primary service.
                              const opt = professionalServices.find(o => o.id === (draftCard.serviceIds?.[0] ?? inviteCompanyPrimary[dialogPendingKey]))
                              const Icon = resolveProfessionalServiceIcon(opt?.slug ?? opt?.name ?? null, opt?.parentName ?? null)
                              return <Icon className="credit-icon-service" style={{ width: 34, height: 34, strokeWidth: 0.75 }} />
                            })()
                          )}
                        </div>
                        <div className="add-pro-name-row">
                          <span className="add-pro-name">
                            {dialogArcoCompany?.name ?? draftCard.companyName}
                          </span>
                          <button
                            type="button"
                            className="add-pro-change"
                            onClick={() => {
                              setDialogArcoCompany(null)
                              setPendingTier23(null)
                              setDialogEmailPrefix("")
                              setDraftCard(d => d ? { ...d, companyName: "", companyId: undefined, companyLogo: null } : d)
                              setCompanySearchQuery("")
                              setCompanySearchResults([])
                              setGoogleResults([])
                              companySearchActive.current = false
                            }}
                          >
                            {tTeam("add_dialog_change")}
                          </button>
                        </div>
                        {/* Reads as the card's own subtitle — the same
                            "service · city" line a professional card
                            carries, so the staged credit looks like the
                            thing it is about to become. */}
                        <div className="add-pro-sub">
                          {[draftCard.serviceName, dialogArcoCompany?.city ?? pendingTier23?.city ?? null]
                            .filter(Boolean)
                            .join(" · ") || tTeam("select_service")}
                        </div>
                      </div>
                    )}

                    {/* Service — pills, in the dialog itself rather than
                        behind a dropdown: at most three, and the reader
                        is choosing, not confirming. */}
                    {dialogCompanySelected && (() => {
                      const draftCompanyServices = draftCard.companyId && inviteCompanyServices[draftCard.companyId]?.length
                        ? inviteCompanyServices[draftCard.companyId]
                        : null
                      // Photographers are credited through their own
                      // cell on the photos tab, so they are not on offer
                      // here — the claim funnel drops them for the same
                      // reason (lib/claim/context.ts).
                      const serviceOptions = (draftCompanyServices ?? professionalServices)
                        .filter((svc) => (svc.slug ?? "") !== "photographer")
                      const groups: { label: string; items: typeof serviceOptions }[] = []
                      const seen = new Set<string>()
                      for (const svc of serviceOptions) {
                        const label = (svc as any).parentName ?? "Other"
                        if (!seen.has(label)) { seen.add(label); groups.push({ label, items: [] }) }
                        groups.find(g => g.label === label)!.items.push(svc)
                      }
                      return (
                        <div className="add-pro-services">
                          {/* .form-label — the same field label the signup
                              funnel uses, so a label is a label everywhere. */}
                          <span className="form-label">
                            {tTeam("select_service")}
                          </span>
                          {/* Only this list scrolls, so the email above it
                              and the button below stay on screen — the two
                              things you need to finish. */}
                          <div className="add-pro-services-scroll">
                          <ServicePills
                            groups={groups.map((g) => ({
                              id: g.label,
                              slug: g.label,
                              label: translateProfessionalService(g.label, locale) ?? g.label,
                              services: g.items.map((svc) => ({
                                id: svc.id,
                                slug: svc.slug ?? svc.name,
                                label: translateProfessionalService(svc.slug ?? svc.name, locale) ?? svc.name,
                              })),
                            }))}
                            selectedIds={draftCard.serviceIds}
                            max={3}
                            // Company-specific list: no categories to sort.
                            groupLabels={!draftCompanyServices}
                            onToggle={(id) => {
                              setDialogHint(null)
                              setDraftCard((d) => {
                                if (!d) return d
                                const isSelected = d.serviceIds.includes(id)
                                if (!isSelected && d.serviceIds.length >= 3) {
                                  toast.error(tToast("max_three_services"))
                                  return d
                                }
                                const newIds = isSelected
                                  ? d.serviceIds.filter((sid) => sid !== id)
                                  : [...d.serviceIds, id]
                                const serviceOrderMap = new Map(serviceOptions.map((ps, i) => [ps.id, i]))
                                const sorted = newIds.slice().sort((a, b) => (serviceOrderMap.get(a) ?? 999) - (serviceOrderMap.get(b) ?? 999))
                                const names = sorted
                                  .map((sid) => {
                                    const ps = serviceOptions.find((o) => o.id === sid)
                                    if (!ps) return null
                                    return translateProfessionalService(ps.slug ?? ps.name, locale) ?? ps.name
                                  })
                                  .filter(Boolean) as string[]
                                const displayName = names.length <= 1 ? (names[0] ?? "") : `${names[0]} +${names.length - 1}`
                                return { ...d, serviceIds: sorted, serviceName: displayName }
                              })
                            }}
                          />
                          </div>
                          {dialogHint === "service" && (
                            <p className="form-note form-note--error">{tTeam("missing_service")}</p>
                          )}
                        </div>
                      )
                    })()}

                    {/* Email — prefix editable before the fixed @domain.
                        Hidden for claimed companies (invite goes to the
                        account). */}
                    {dialogCompanySelected && !dialogArcoCompany?.ownerId && (
                      <div className="add-pro-email">
                        {/* Label, field + domain on one row, then the line
                            that says what pressing the button will do —
                            the same shape the signup funnel uses to ask
                            for an address. */}
                        <label className="form-label" htmlFor="add-pro-email">
                          {tTeam("email_label")}
                        </label>
                        <div className="form-email" style={{ marginBottom: 0 }}>
                          {dialogEmailDomain ? (
                            <>
                              <input
                                id="add-pro-email"
                                className={`form-input${dialogHint === "email" ? " form-input--error" : ""}`}
                                value={dialogEmailPrefix}
                                onChange={e => { setDialogHint(null); setDialogEmailPrefix(e.target.value) }}
                                placeholder={dialogEmailLoading ? "…" : tTeam("name_placeholder")}
                                disabled={dialogSaving}
                                autoComplete="off"
                                spellCheck={false}
                              />
                              <span className="form-email-domain" title={`@${dialogEmailDomain}`}>@{dialogEmailDomain}</span>
                            </>
                          ) : (
                            <input
                              id="add-pro-email"
                              className={`form-input${dialogHint === "email" ? " form-input--error" : ""}`}
                              value={dialogEmailPrefix}
                              onChange={e => { setDialogHint(null); setDialogEmailPrefix(e.target.value) }}
                              placeholder={tTeam("email_invite_placeholder")}
                              disabled={dialogSaving}
                            />
                          )}
                        </div>
                        {dialogHint === "email" && (
                          <p className="form-note form-note--error">{tTeam("missing_email")}</p>
                        )}
                      </div>
                    )}

                    {/* Submit — only once a company is staged */}
                    {dialogCompanySelected && (
                    <div className="add-pro-footer" style={{ display: "flex", justifyContent: "flex-end", margin: "20px 28px 28px" }}>
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={dialogSaving}
                        /* Keeps its words while it works. Swapping the
                           label for "…" shrank the button to a grey
                           square, which reads as "gone" rather than
                           "busy" — and the one thing you want at that
                           moment is proof that you pressed the right
                           thing. */
                        style={{ flexShrink: 0, opacity: dialogSaving ? 0.6 : 1, cursor: dialogSaving ? "default" : undefined }}
                        onClick={() => {
                          if (!draftCard || draftCard.serviceIds.length === 0) {
                            setDialogHint("service")
                            return
                          }
                          if (!dialogEmailOk) {
                            setDialogHint("email")
                            return
                          }
                          setDialogHint(null)
                          void submitAddDialog()
                        }}
                      >
                        {editingCreditId ? tTeam("change_professional") : tTeam("add_professional")}
                      </button>
                    </div>
                    )}
                  </>
                )}
                <span className="ec-badge">
                  <span className="ec-ico"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 3a2.83 2.83 0 114 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></span>
                  <span className="ec-txt">{t("edit_badge")}</span>
                </span>
                <button
                  className="card-del"
                  onClick={() => { setDraftCard(null); setPendingTier23(null); setEditingInviteField(null) }}
                  aria-label={tTeam("remove_aria")}
                >
                  <Trash2 size={13} />
                </button>

                {/* Service — dropdown */}
                <div className="credit-slot-service" style={{ position: "relative", marginBottom: 16 }}>
                  <span
                    className="arco-eyebrow editable-hint"
                    style={{ display: "inline", cursor: "pointer", paddingBottom: 1, color: draftCard.serviceIds.length > 0 ? undefined : "#016D75" }}
                    onClick={e => { e.stopPropagation(); setEditingInviteField({ inviteId: "__draft__", field: "service" }) }}
                  >
                    {draftCard.serviceName || tTeam("select_service")}
                  </span>
                  {editingInviteField?.inviteId === "__draft__" && editingInviteField.field === "service" && (() => {
                    // Use company-specific services if the draft has an Arco company
                    const draftCompanyServices = draftCard.companyId && inviteCompanyServices[draftCard.companyId]?.length
                      ? inviteCompanyServices[draftCard.companyId]
                      : null
                    const serviceOptions = (draftCompanyServices ?? professionalServices)
                      .filter((svc) => ((svc as { slug?: string | null }).slug ?? "") !== "photographer")
                    const groups: { label: string; items: typeof serviceOptions }[] = []
                    const seen = new Set<string>()
                    for (const s of serviceOptions) {
                      const label = (s as any).parentName ?? "Other"
                      if (!seen.has(label)) { seen.add(label); groups.push({ label, items: [] }) }
                      groups.find(g => g.label === label)!.items.push(s)
                    }
                    return (
                      <>
                        <div className="service-menu-overlay" onClick={() => setEditingInviteField(null)} />
                        <div className="service-menu">
                          {groups.map((g, gi) => (
                            <div key={g.label}>
                              {gi > 0 && <div className="company-search-divider" />}
                              <div className="service-group-label">{translateProfessionalService(g.label, locale) ?? g.label}</div>
                              {g.items.map(s => {
                                const isSelected = draftCard.serviceIds.includes(s.id)
                                const atMax = !isSelected && draftCard.serviceIds.length >= 3
                                return (
                                <button
                                  key={s.id}
                                  className={`filter-dropdown-option service-opt${atMax ? " disabled" : ""}`}
                                  data-checked={isSelected}
                                  disabled={atMax}
                                  onClick={e => {
                                    e.stopPropagation()
                                    setDraftCard(d => {
                                      if (!d) return d
                                      if (!isSelected && d.serviceIds.length >= 3) {
                                        toast.error(tToast("max_three_services"))
                                        return d
                                      }
                                      const newIds = isSelected ? d.serviceIds.filter(sid => sid !== s.id) : [...d.serviceIds, s.id]
                                      const serviceOrderMap = new Map(serviceOptions.map((ps, i) => [ps.id, i]))
                                      const sorted = newIds.slice().sort((a, b) => (serviceOrderMap.get(a) ?? 999) - (serviceOrderMap.get(b) ?? 999))
                                      const names = sorted
                                        .map(sid => {
                                          const ps = serviceOptions.find(o => o.id === sid)
                                          if (!ps) return null
                                          return translateProfessionalService(ps.slug ?? ps.name, locale) ?? ps.name
                                        })
                                        .filter(Boolean) as string[]
                                      const displayName = names.length <= 1 ? (names[0] ?? tTeam("select_service")) : `${names[0]} +${names.length - 1}`
                                      return { ...d, serviceIds: newIds, serviceName: displayName }
                                    })
                                    // Deliberately still open: up to three
                                    // services go on one credit.
                                  }}
                                >
                                  <div className="filter-dropdown-option-left">
                                    <div className="filter-checkbox">{isSelected && (
                                      <svg width="9" height="9" viewBox="0 0 9 9" fill="none"><path d="M1.5 4.5l2 2L7.5 2" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                    )}</div>
                                    <span className="filter-dropdown-label">{translateProfessionalService(s.slug ?? s.name, locale) ?? s.name}</span>
                                  </div>
                                </button>
                                )
                              })}
                            </div>
                          ))}
                        </div>
                      </>
                    )
                  })()}
                </div>

                {/* Icon */}
                <div className="credit-icon">
                  {draftCard.companyLogo ? (
                    <LogoFill src={draftCard.companyLogo} alt={draftCard.companyName} />
                  ) : (
                    (() => {
                      const opt = professionalServices.find(o => o.id === draftCard.serviceIds?.[0])
                      const Icon = resolveProfessionalServiceIcon(opt?.slug ?? opt?.name ?? null, opt?.parentName ?? null)
                      return <Icon className="credit-icon-service" style={{ width: 34, height: 34, strokeWidth: 0.75, color: draftCard.companyName ? undefined : "#d4d4d2" }} />
                    })()
                  )}
                </div>

                {/* Company name — search */}
                <div className="credit-slot-name" style={{ position: "relative", width: "100%", marginBottom: 6 }}>
                  <h3
                    className="arco-label"
                    style={{ cursor: "text", color: draftCard.companyName && !(editingInviteField?.inviteId === "__draft__" && editingInviteField.field === "company") ? undefined : "#b0b0ae" }}
                    onClick={e => {
                      e.stopPropagation()
                      if (!(editingInviteField?.inviteId === "__draft__" && editingInviteField.field === "company")) {
                        companySearchActive.current = false
                        selectAllOnMount.current = false
                        setCompanySearchQuery(draftCard.companyName)
                        setCompanySearchResults([])
                        setGoogleResults([])
                        setEditingInviteField({ inviteId: "__draft__", field: "company" })
                      }
                    }}
                    onDoubleClick={e => {
                      e.stopPropagation()
                      companySearchActive.current = false
                      selectAllOnMount.current = true
                      setCompanySearchQuery(draftCard.companyName)
                      setCompanySearchResults([])
                      setGoogleResults([])
                      setEditingInviteField({ inviteId: "__draft__", field: "company" })
                    }}
                  >
                    {editingInviteField?.inviteId === "__draft__" && editingInviteField.field === "company" ? (
                      <>
                        <div style={{ position: "fixed", inset: 0, zIndex: 10 }} onClick={e => { e.stopPropagation(); setEditingInviteField(null); setCompanySearchQuery(""); setCompanySearchResults([]); setGoogleResults([]); companySearchActive.current = false }} />
                        <input
                          ref={el => {
                            if (el && selectAllOnMount.current) {
                              selectAllOnMount.current = false
                              requestAnimationFrame(() => el.select())
                            }
                          }}
                          autoFocus
                          className="card-field-inp"
                          style={{ fontSize: "inherit", fontWeight: "inherit", lineHeight: "inherit" }}
                          value={companySearchQuery}
                          onChange={e => { companySearchActive.current = true; searchCompanies(e.target.value) }}
                          placeholder={tTeam("company_search_placeholder")}
                          onClick={e => e.stopPropagation()}
                        />
                        {companySearchActive.current && (companySearchResults.length > 0 || googleResults.length > 0 || companySearchQuery.trim().length >= 2) && (
                          <div className="company-search-menu">
                            {companySearchResults.map(c => (
                              <button
                                key={c.id}
                                className="company-search-row"
                                onClick={e => { e.stopPropagation(); void saveDraftCardWithCompany(c.id, c.email, !!c.owner_id) }}
                              >
                                <span>{c.name}{c.city ? ` · ${c.city}` : ""}</span>
                                {c.owner_id && (
                                  <span className="tier-badge arco">{tTeam("tier_on_arco")}</span>
                                )}
                              </button>
                            ))}
                            {googleResults.length > 0 && companySearchResults.length > 0 && <div className="company-search-divider" />}
                            {googleResults.map(g => (
                              <button
                                key={g.placeId}
                                className="company-search-row"
                                onClick={e => { e.stopPropagation(); setDraftCard(d => d ? { ...d, companyName: g.name } : d); handleSelectTier23Company("__draft__", g.name, g.placeId, g.city) }}
                              >
                                <span>{g.name}{g.city ? ` · ${g.city}` : ""}</span>
                              </button>
                            ))}
                            {companySearchQuery.trim().length >= 2 && !isSearchingCompanies && !companySearchResults.some(c => c.name.toLowerCase() === companySearchQuery.trim().toLowerCase()) && (
                              <>
                                {(companySearchResults.length > 0 || googleResults.length > 0) && <div className="company-search-divider" />}
                                <div
                                  className="company-search-add"
                                  style={{ cursor: "default", opacity: 0.5 }}
                                  onClick={e => { e.stopPropagation(); toast.info(tTeam("manual_creation_unavailable")) }}
                                >
                                  <Plus size={12} />
                                  <span>{tTeam("add_company_quoted", { name: companySearchQuery.trim() })}</span>
                                </div>
                              </>
                            )}
                            {isSearchingCompanies && (
                              <div className="company-search-row" style={{ color: "#a1a1a0", cursor: "default" }}>{tSpecs("searching")}</div>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="editable-hint">{draftCard.companyName || tTeam("company_name_placeholder")}</span>
                    )}
                  </h3>
                </div>

                {/* Email — only shown for tier 2/3 (Places / manual) companies */}
                {pendingTier23?.inviteId === "__draft__" && (
                  <p
                    className="arco-card-subtitle"
                    style={{ marginBottom: 0, cursor: "pointer", color: "#016D75" }}
                    onClick={e => { e.stopPropagation(); setEditingInviteField({ inviteId: "__draft__", field: "email" }) }}
                  >
                    {editingInviteField?.inviteId === "__draft__" && editingInviteField.field === "email" ? (
                      pendingTier23.domain ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 0 }}>
                          <input
                            autoFocus
                            className="email-prefix-inp"
                            key={pendingTier23.prefillEmail?.startsWith("@") === false ? pendingTier23.prefillEmail : "empty"}
                            ref={el => { if (el) autoSizeInput(el) }}
                            defaultValue={pendingTier23.prefillEmail && !pendingTier23.prefillEmail.startsWith("@") ? pendingTier23.prefillEmail.split("@")[0] : ""}
                            onChange={e => autoSizeInput(e.target)}
                            onBlur={e => {
                              const name = e.target.value.trim()
                              if (name) void saveTier23Company("__draft__", `${name}@${pendingTier23.domain}`)
                            }}
                            onKeyDown={e => {
                              if (e.key === "Enter") {
                                const name = (e.target as HTMLInputElement).value.trim()
                                if (name) void saveTier23Company("__draft__", `${name}@${pendingTier23.domain}`)
                              }
                              if (e.key === "Escape") { setEditingInviteField(null); setPendingTier23(null) }
                            }}
                            placeholder={tTeam("name_placeholder")}
                            onClick={e => e.stopPropagation()}
                          />
                          <span style={{ color: "var(--arco-mid-grey)" }}>@{pendingTier23.domain}</span>
                        </span>
                      ) : (
                        <input
                          autoFocus
                          className="card-field-inp"
                          style={{ fontSize: "inherit", fontWeight: "inherit", lineHeight: "inherit", color: "inherit" }}
                          defaultValue=""
                          onBlur={e => void saveTier23Company("__draft__", e.target.value.trim())}
                          onKeyDown={e => {
                            if (e.key === "Enter") void saveTier23Company("__draft__", (e.target as HTMLInputElement).value.trim())
                            if (e.key === "Escape") { setEditingInviteField(null); setPendingTier23(null) }
                          }}
                          placeholder={tTeam("email_invite_placeholder")}
                          onClick={e => e.stopPropagation()}
                        />
                      )
                    ) : (
                      <span className="editable-hint">{pendingTier23.domain ? tTeam("email_invite_hint", { domain: pendingTier23.domain }) : tTeam("email_invite_placeholder")}</span>
                    )}
                  </p>
                )}
              </div>
              </>
            )}

            {CREDITS_EDIT_LAYOUT === "rows" && !professionalsLoading && !flatInvites.some(inv => !inv.isOwner) && (
              <div
                className="arco-banner arco-banner--highlight credits-empty"
                style={draftCard ? { opacity: 0.4 } : undefined}
              >
                <div style={{ minWidth: 0 }}>
                  <p className="arco-banner-title">{tTeam("empty_title")}</p>
                  <p className="arco-banner-body">{tTeam("empty_body")}</p>
                </div>
                {/* No dismiss: this tier leaves on its own the moment
                    someone is credited. */}
                <div className="arco-banner-actions">
                  <button
                    type="button"
                    className="btn-tertiary btn-tertiary-accent"
                    disabled={Boolean(draftCard)}
                    onClick={() => {
                      if (draftCard) return
                      setDraftCard({ serviceIds: [], serviceName: "", companyName: "", companyLogo: null, email: "" })
                      companySearchActive.current = false
                      setCompanySearchQuery("")
                      setCompanySearchResults([])
                      setGoogleResults([])
                      setDialogArcoCompany(null)
                      setDialogEmailPrefix("")
                    }}
                  >
                    {tTeam("add_professional")}
                  </button>
                </div>
              </div>
            )}

            {/* Add Professional card (grid layout only) */}
            {CREDITS_EDIT_LAYOUT !== "rows" && (
            <div
              className="add-pro-tile"
              onClick={() => {
                if (draftCard) return
                setDraftCard({ serviceIds: [], serviceName: "", companyName: "", companyLogo: null, email: "" })
                if (CREDITS_ADD_FLOW === "dialog") {
                  companySearchActive.current = false
                  setCompanySearchQuery("")
                  setCompanySearchResults([])
                  setGoogleResults([])
                  setDialogArcoCompany(null)
                  setDialogEmailPrefix("")
                }
              }}
              style={draftCard ? { opacity: 0.4, cursor: "default" } : undefined}
            >
              <Plus size={18} className="add-pro-icon" style={{ color: "#a1a1a0", marginBottom: 4, transition: "color .18s" }} />
              <span className="add-pro-label" style={{ fontSize: 12, color: "#a1a1a0", letterSpacing: ".03em", fontWeight: 400, transition: "color .18s" }}>{tTeam("add_professional")}</span>
            </div>
            )}
          </div>

          {/* Dedup warning dialog */}
          {dupWarning && (
            <div className="popup-overlay" onClick={() => setDupWarning(null)}>
              <div className="popup-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
                <div className="popup-header">
                  <h3 className="arco-section-title">{tTeam("duplicate_dialog_title")}</h3>
                  <button type="button" className="popup-close" onClick={() => setDupWarning(null)} aria-label={tActions("close")}>✕</button>
                </div>
                <p className="arco-body-text" style={{ marginBottom: 16 }}>
                  {tTeam("duplicate_dialog_description")}
                </p>

                {/* Company preview */}
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", background: "var(--arco-off-white, #f7f7f5)", borderRadius: 6, marginBottom: 20 }}>
                  <div style={{ width: 40, height: 40, borderRadius: "50%", background: "var(--arco-surface)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden" }}>
                    {dupWarning.existingLogo ? (
                      <img src={dupWarning.existingLogo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <span style={{ fontSize: 14, fontWeight: 300, color: "var(--arco-mid)" }}>
                        {dupWarning.existingName.split(" ").filter(Boolean).length >= 2
                          ? dupWarning.existingName.split(" ")[0][0] + dupWarning.existingName.split(" ")[1][0]
                          : dupWarning.existingName.substring(0, 2)}
                      </span>
                    )}
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500, color: "var(--arco-black)" }}>{dupWarning.existingName}</div>
                    <div style={{ fontSize: 12, color: "var(--arco-mid-grey)" }}>
                      {dupWarning.existingProjectCount === 1
                        ? tTeam("project_count_one", { count: dupWarning.existingProjectCount })
                        : tTeam("project_count_other", { count: dupWarning.existingProjectCount })}
                    </div>
                  </div>
                </div>

                <div className="popup-actions">
                  <button className="btn-tertiary" onClick={() => setDupWarning(null)} style={{ flex: 1 }}>
                    {tActions("cancel")}
                  </button>
                  <button className="btn-primary" onClick={() => void handleDupLinkExisting()} style={{ flex: 1 }}>
                    {tTeam("duplicate_link_company")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Merken — fase 1 van de merkenlaag, alleen voor admins. Eigen
            sectie en eigen acties (brand-actions.ts), los van de credits
            hierboven: de eigenaar krijgt hem later door de guard te
            verruimen, niet door hier iets te verbouwen. */}
        {(isAdmin || viewerIsAdmin) && projectId && <ProjectBrandsEditor projectId={projectId} />}

      </div>


      <Footer maxWidth="max-w-7xl" />

      {/* ── Modals ──────────────────────────────────────────────────── */}
      <ListingStatusModal
        open={showStatusModal}
        onClose={handleCloseStatusModal}
        onSave={handleStatusSave}
        project={statusModalProject}
        selectedStatus={selectedStatus}
        onStatusChange={(value) => setSelectedStatus(value)}
        statusOptions={statusOptions}
        saveDisabled={!canSaveStatus}
        isPendingAdminReview={isPendingAdminReview}
        isDraft={projectStatus === "draft"}
        isRejected={projectStatus === "rejected"}
        rejectionReason={storedRejectionReason}
        onSubmitForReview={handleSubmitForReview}
        isSubmittingForReview={isSubmittingForReview}
        limitReachedForNewActivation={limitReachedForNewActivation}
      />

      <RejectedNoticeModal
        open={showRejectedNotice}
        onClose={() => setShowRejectedNotice(false)}
        rejectionReason={storedRejectionReason}
      />

      {featurePhotoSelectorModal}

      {/* Select services popup */}
      {isServiceModalOpen && (
        <div className="popup-overlay" onClick={() => handleServiceModalOpenChange(false)}>
          <div
            className="popup-card"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 640, maxHeight: "80vh", display: "flex", flexDirection: "column", padding: 0 }}
          >
            {/* Header — grey background */}
            <div
              style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                padding: "20px 28px",
                background: "var(--arco-off-white, #f7f7f5)", borderRadius: "12px 12px 0 0", flexShrink: 0,
              }}
            >
              <h3 className="arco-section-title" style={{ margin: 0 }}>{tTeam("select_services_modal_title")}</h3>
              <button type="button" className="popup-close" onClick={() => handleServiceModalOpenChange(false)} aria-label={tActions("close")}>
                ✕
              </button>
            </div>

            {/* Scrollable body */}
            <div style={{ flex: 1, overflowY: "auto", padding: "12px 28px 28px" }}>
              {professionalServices.length === 0 ? (
                <p className="arco-body-text" style={{ color: "var(--arco-mid-grey)" }}>
                  {tTeam("services_unavailable")}
                </p>
              ) : (
                <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))" }}>
                  {professionalServices.map((service) => {
                    const isSelected = serviceSelectionDraft.includes(service.id)
                    const IconComponent = resolveProfessionalServiceIcon(service.slug, service.parentName)
                    return (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => toggleServiceInDraft(service.id)}
                        aria-pressed={isSelected}
                        style={{
                          display: "flex", flexDirection: "column", padding: 14, borderRadius: 8,
                          border: isSelected ? "2px solid var(--arco-black)" : "2px solid var(--arco-light-grey)",
                          background: isSelected ? "var(--arco-off-white)" : "#fff",
                          textAlign: "left", cursor: "pointer", transition: "border-color 0.15s",
                        }}
                      >
                        <IconComponent aria-hidden style={{ width: 22, height: 22, marginBottom: 10 }} />
                        <span style={{ fontSize: 13, fontWeight: 500 }}>
                          {translateProfessionalService(service.slug ?? service.name, locale) ?? service.name}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Sticky footer */}
            <div
              style={{
                display: "flex", gap: 10, justifyContent: "flex-end",
                padding: "16px 28px", borderTop: "1px solid var(--arco-rule)",
                background: "var(--arco-off-white, #f7f7f5)", borderRadius: "0 0 12px 12px", flexShrink: 0,
              }}
            >
              <button type="button" className="btn-tertiary" onClick={() => handleServiceModalOpenChange(false)} disabled={isUpdatingServices} style={{ fontSize: 14, padding: "10px 20px" }}>
                {tActions("cancel")}
              </button>
              <button type="button" className="btn-secondary" onClick={() => void handleSaveServiceSelection()} disabled={isUpdatingServices} style={{ fontSize: 14, padding: "10px 20px" }}>
                {isUpdatingServices ? tActions("saving") : tActions("save")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invite professional popup */}
      {inviteDialogOpen && (
        <div className="popup-overlay" onClick={() => handleInviteDialogChange(false)}>
          <div
            className="popup-card"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 440, display: "flex", flexDirection: "column", padding: 0 }}
          >
            {/* Header — grey background */}
            <div
              style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                padding: "20px 28px",
                background: "var(--arco-off-white, #f7f7f5)", borderRadius: "12px 12px 0 0", flexShrink: 0,
              }}
            >
              <h3 className="arco-section-title" style={{ margin: 0 }}>{editingInviteId ? tTeam("invite_dialog_title_update") : tTeam("invite_dialog_title_invite")}</h3>
              <button type="button" className="popup-close" onClick={() => handleInviteDialogChange(false)} aria-label={tActions("close")}>
                ✕
              </button>
            </div>

            {/* Body */}
            <div style={{ padding: "12px 28px 28px" }}>
              {inviteServiceId && (
                <p className="arco-body-text" style={{ color: "var(--arco-mid-grey)", marginBottom: 16 }}>
                  {tTeam("invite_service_label", { name: (() => {
                    const s = professionalServices.find(o => o.id === inviteServiceId)
                    if (!s) return ""
                    return translateProfessionalService(s.slug ?? s.name, locale) ?? s.name
                  })() })}
                </p>
              )}

              {inviteError && (
                <div style={{ marginBottom: 16, padding: 12, borderRadius: 6, background: "#fef2f2", border: "1px solid #fecaca", fontSize: 13, color: "#b91c1c" }}>
                  {inviteError}
                </div>
              )}

              <div>
                <label htmlFor="invite-email" style={{ display: "block", fontSize: 13, fontWeight: 500, marginBottom: 6, color: "var(--arco-black)" }}>
                  {tTeam("invite_email_label")}
                </label>
                <input
                  id="invite-email"
                  type="email"
                  className="form-input"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  disabled={isInviteMutating}
                  placeholder={tTeam("invite_email_placeholder")}
                  style={{ marginBottom: 0 }}
                />
                <p className="arco-body-text" style={{ color: "var(--arco-mid-grey)", marginTop: 8, fontSize: 13 }}>
                  {tTeam("invite_review_hint")}
                </p>
              </div>
            </div>

            {/* Sticky footer */}
            <div
              style={{
                display: "flex", gap: 10, justifyContent: "flex-end",
                padding: "16px 28px", borderTop: "1px solid var(--arco-rule)",
                background: "var(--arco-off-white, #f7f7f5)", borderRadius: "0 0 12px 12px", flexShrink: 0,
              }}
            >
              <button type="button" className="btn-tertiary" onClick={() => handleInviteDialogChange(false)} disabled={isInviteMutating} style={{ fontSize: 14, padding: "10px 20px" }}>
                {tActions("cancel")}
              </button>
              <button type="button" className="btn-secondary" onClick={() => void handleInviteSubmit()} disabled={isInviteMutating} style={{ fontSize: 14, padding: "10px 20px" }}>
                {isInviteMutating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {tActions("add_to_project")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Submit for review popup ──────────────────────────── */}
      {/* Low resolution warning popup */}
      {showLowResWarning && (
        <div className="popup-overlay" onClick={() => setShowLowResWarning(false)}>
          <div className="popup-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div className="popup-header">
              <h3 className="arco-section-title">{tLowRes("title")}</h3>
              <button type="button" className="popup-close" onClick={() => setShowLowResWarning(false)} aria-label={tActions("close")}>✕</button>
            </div>
            <div className="arco-alert arco-alert--warn" style={{ marginBottom: 24 }}>
              <svg className="arco-alert-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 1L1 14h14L8 1z" /><path d="M8 6v3" /><circle cx="8" cy="11.5" r="0.5" fill="currentColor" stroke="none" />
              </svg>
              {/* t.rich (not t + dangerouslySetInnerHTML) because the
                   messages carry <strong> rich-text tags — next-intl
                   treats those as ICU markup and needs a handler,
                   otherwise it silently returns the raw key path. */}
              <div>
                {tLowRes.rich(
                  lowResCount === 1 ? "warning_one" : "warning_other",
                  {
                    count: lowResCount,
                    strong: (chunks) => <strong>{chunks}</strong>,
                  },
                )}
              </div>
            </div>
            <div className="popup-actions">
              <button
                type="button"
                className="btn-tertiary"
                style={{ flex: 1 }}
                onClick={() => setShowLowResWarning(false)}
              >
                {tActions("go_back")}
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: 1 }}
                onClick={() => {
                  setShowLowResWarning(false)
                  setHighlightMissingFields(false)
                  setShowSubmitReviewPopup(true)
                }}
              >
                {tLowRes("submit_anyway")}
              </button>
            </div>
          </div>
        </div>
      )}

      {showSubmitReviewPopup && (() => {
        const title = detailsForm.projectTitle?.trim()
        const desc = descriptionPlainText?.trim()
        const location = detailsForm.city?.trim() || detailsForm.region?.trim()
        const type = detailsForm.category || detailsForm.projectType
        const scope = specScope || primarySpaceId
        const style = detailsForm.projectStyle
        const photoCount = uploadedPhotos.length
        const taggedPhotoIds = new Set<string>()
        for (const photoIds of Object.values(featurePhotos)) {
          for (const pid of photoIds) taggedPhotoIds.add(pid)
        }
        const taggedCount = taggedPhotoIds.size
        const profCount = flatInvites.filter(inv => !inv.isOwner).length

        const required = [
          { label: tSubmit("req_project_name"), ok: Boolean(title) },
          { label: tSubmit("req_description"), ok: Boolean(desc) },
          { label: tSubmit("req_location"), ok: Boolean(location) },
          { label: tSubmit("req_type"), ok: projectKind === "partial" || Boolean(type) },
          { label: tSubmit("req_scope"), ok: Boolean(scope) },
          // Stijl is niet verplicht bij een ruimteproject: een zwembad of
          // tuin past vaak in geen van de woonstijlen.
          ...(projectKind === "partial" ? [] : [{ label: tSubmit("req_style"), ok: Boolean(style) }]),
          { label: tSubmit("req_min_photos"), ok: photoCount >= 5 },
        ]
        const allRequiredMet = required.every(r => r.ok)

        const recommendations = [
          { label: tSubmit("rec_more_photos"), ok: photoCount >= 20 },
          { label: tSubmit("rec_tag_photos"), ok: photoCount > 0 && taggedCount === photoCount },
          { label: tSubmit("rec_credit_more", { count: profCount }), ok: profCount >= 1 },
        ]

        return (
          <div className="popup-overlay" onClick={() => { setShowSubmitReviewPopup(false); if (!allRequiredMet) setHighlightMissingFields(true) }}>
            <div className="popup-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
              <div className="popup-header">
                <h3 className="arco-section-title">{adminPublishes ? tSubmit("publish_trigger") : tSubmit("title")}</h3>
                <button type="button" className="popup-close" onClick={() => { setShowSubmitReviewPopup(false); if (!allRequiredMet) setHighlightMissingFields(true) }} aria-label={tActions("close")}>✕</button>
              </div>

              {/* Required fields */}
              <p style={{ fontSize: 12, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--arco-mid-grey)", marginBottom: 12 }}>{tSubmit("required_label")}</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 24 }}>
                {required.map(r => (
                  <div key={r.label} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 300, color: r.ok ? "var(--arco-mid-grey)" : "#dc2626" }}>
                    {r.ok ? (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#016D75" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 8l4 4 8-8" /></svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#dc2626" strokeWidth="2" strokeLinecap="round"><circle cx="8" cy="8" r="6" /></svg>
                    )}
                    {r.label}
                  </div>
                ))}
              </div>

              {/* Recommendations */}
              <p style={{ fontSize: 12, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--arco-mid-grey)", marginBottom: 12 }}>{tSubmit("recommended_label")}</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 24 }}>
                {recommendations.map(r => (
                  <div key={r.label} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 300, color: r.ok ? "var(--arco-mid-grey)" : "var(--arco-mid-grey)" }}>
                    {r.ok ? (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#016D75" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 8l4 4 8-8" /></svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#d4d4d2" strokeWidth="2" strokeLinecap="round"><circle cx="8" cy="8" r="6" /></svg>
                    )}
                    {r.label}
                  </div>
                ))}
              </div>

              {/* Info note */}
              {profCount > 0 && (
                <p style={{ fontSize: 12, fontWeight: 300, color: "var(--arco-mid-grey)", marginBottom: 20, lineHeight: 1.5 }}>
                  {tSubmit("invites_note")}
                </p>
              )}

              {/* Actions */}
              <div className="popup-actions">
                <button className="btn-tertiary" onClick={() => { setShowSubmitReviewPopup(false); if (!allRequiredMet) setHighlightMissingFields(true) }} style={{ flex: 1 }}>
                  {tSubmit("back_to_editing")}
                </button>
                <button
                  className="btn-primary"
                  disabled={!allRequiredMet || isSubmittingForReview}
                  onClick={handleSubmitForReview}
                  style={{ flex: 1 }}
                >
                  {adminPublishes
                    ? tSubmit(isSubmittingForReview ? "publishing" : "publish_trigger")
                    : isSubmittingForReview ? tSubmit("submitting") : tSubmit("submit")}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ── Admin rejection modal ─────────────────────────────── */}
      {showRejectModal && (
        <div className="popup-overlay" onClick={() => { if (!isRejecting) { setShowRejectModal(false); setRejectionReason(""); setSelectedRejectionReasons([]) } }}>
          <div className="popup-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div className="popup-header">
              <h3 className="arco-section-title">{tReject("title")}</h3>
              <button
                type="button"
                className="popup-close"
                onClick={() => { setShowRejectModal(false); setRejectionReason(""); setSelectedRejectionReasons([]) }}
                aria-label={tActions("close")}
              >
                ✕
              </button>
            </div>
            <p style={{ fontSize: 13, fontWeight: 300, color: "var(--arco-light)", margin: "0 0 16px" }}>
              {tReject("description")}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
              {REJECTION_REASON_OPTIONS.map(({ key, label }) => {
                // The canonical English label is what gets STORED — the
                // email maps it back to a full sentence, and that lookup
                // only works on the canonical phrase, never on the
                // reviewer's translated label.
                const shown = tReject(`reason_${key}`)
                const isSelected = selectedRejectionReasons.includes(label)
                const emailCopy = REJECTION_REASON_EMAIL_COPY[key]?.[locale === "nl" ? "nl" : "en"]
                const infoOpen = openReasonInfo === key
                return (
                  <div key={key} className="reject-reason-row" style={{ position: "relative", display: "flex" }}>
                    <button
                      type="button"
                      onClick={() => setSelectedRejectionReasons((prev) =>
                        isSelected ? prev.filter((r) => r !== label) : [...prev, label]
                      )}
                      style={{
                        flex: 1,
                        display: "flex", alignItems: "center", gap: 10,
                        padding: "10px 38px 10px 14px", borderRadius: 3, cursor: "pointer",
                        fontSize: 13, fontWeight: 400, textAlign: "left",
                        background: isSelected ? "var(--arco-surface)" : "#fff",
                        border: isSelected ? "1px solid #1c1c1a" : "1px solid #e5e5e4",
                        color: "#1c1c1a", transition: "border-color .15s, background .15s",
                      }}
                    >
                      <span style={{
                        width: 16, height: 16, borderRadius: 3, flexShrink: 0,
                        border: isSelected ? "none" : "1.5px solid #d4d4d2",
                        background: isSelected ? "#1c1c1a" : "transparent",
                        display: "flex", alignItems: "center", justifyContent: "center",
                      }}>
                        {isSelected && (
                          <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
                            <path d="M3 8l4 4 6-7" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </span>
                      {shown}
                    </button>
                    {/* Sibling of the row button, not a child: a button
                        inside a button is invalid and swallows the click. */}
                    {emailCopy && (
                      <button
                        type="button"
                        aria-label={emailCopy}
                        onClick={() => setOpenReasonInfo((prev) => (prev === key ? null : key))}
                        style={{
                          position: "absolute", top: 0, right: 0, height: "100%", width: 34,
                          display: "flex", alignItems: "center", justifyContent: "center",
                          background: "none", border: "none", padding: 0, cursor: "pointer",
                          color: infoOpen ? "#1c1c1a" : "var(--arco-mid-grey)",
                        }}
                      >
                        <Info size={13} style={{ flexShrink: 0 }} />
                      </button>
                    )}
                    {infoOpen && emailCopy && (
                      <span className="arco-infobox" style={{
                        position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 30,
                        width: 300,
                      }}>
                        <span className="arco-infobox-label">
                          {tReject("email_preview_label")}
                        </span>
                        {emailCopy}
                      </span>
                    )}
                  </div>
                )
              })}

              {/* Other — with free text */}
              <div>
                <button
                  type="button"
                  onClick={() => {
                    if (rejectionReason) {
                      setRejectionReason("")
                    } else {
                      setRejectionReason(" ")
                    }
                  }}
                  style={{
                    display: "flex", alignItems: "center", gap: 10, width: "100%",
                    padding: "10px 14px", borderRadius: rejectionReason ? "3px 3px 0 0" : 3, cursor: "pointer",
                    fontSize: 13, fontWeight: 400, textAlign: "left",
                    background: rejectionReason ? "var(--arco-surface)" : "#fff",
                    border: rejectionReason ? "1px solid #1c1c1a" : "1px solid #e5e5e4",
                    borderBottom: rejectionReason ? "none" : undefined,
                    color: "#1c1c1a", transition: "border-color .15s, background .15s",
                  }}
                >
                  <span style={{
                    width: 16, height: 16, borderRadius: 3, flexShrink: 0,
                    border: rejectionReason ? "none" : "1.5px solid #d4d4d2",
                    background: rejectionReason ? "#1c1c1a" : "transparent",
                    display: "flex", alignItems: "center", justifyContent: "center",
                  }}>
                    {rejectionReason && (
                      <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
                        <path d="M3 8l4 4 6-7" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </span>
                  {tReject("other")}
                </button>
                {rejectionReason !== "" && (
                  <textarea
                    className="w-full px-3 py-2 text-sm outline-none transition-colors resize-none"
                    style={{
                      border: "1px solid #1c1c1a", borderTop: "none",
                      borderRadius: "0 0 3px 3px", background: "var(--arco-surface)",
                    }}
                    rows={2}
                    placeholder={tReject("other_placeholder")}
                    value={rejectionReason.trim() === "" ? "" : rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    autoFocus
                  />
                )}
              </div>
            </div>
            <div className="popup-actions">
              <button
                type="button"
                className="btn-tertiary"
                onClick={() => { setShowRejectModal(false); setRejectionReason(""); setSelectedRejectionReasons([]) }}
                disabled={isRejecting}
                style={{ flex: 1 }}
              >
                {tActions("cancel")}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleAdminReject()}
                disabled={isRejecting || (selectedRejectionReasons.length === 0 && !rejectionReason.trim())}
                style={{ flex: 1 }}
              >
                {isRejecting ? tReject("rejecting") : tReject("reject")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete project confirmation ───────────────────────── */}
      {/* ── Upload progress popup ────────────────────────────── */}
      {showUploadPopup && uploadTracker.length > 0 && (
        <div className="popup-overlay" onClick={() => { if (!isUploading) { setShowUploadPopup(false); setUploadTracker(prev => { prev.forEach(f => URL.revokeObjectURL(f.thumbnail)); return [] }) } }}>
          <div className="popup-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="popup-header">
              <h3 className="arco-section-title">
                {isUploading
                  ? (uploadTracker.length === 1
                      ? tUpload("uploading_one", { count: uploadTracker.length })
                      : tUpload("uploading_other", { count: uploadTracker.length }))
                  : uploadTracker.some(f => f.status === "error")
                    ? tUpload("completed_with_errors")
                    : tUpload("upload_complete")}
              </h3>
              {!isUploading && (
                <button type="button" className="popup-close" onClick={() => { setShowUploadPopup(false); setUploadTracker(prev => { prev.forEach(f => URL.revokeObjectURL(f.thumbnail)); return [] }) }} aria-label={tActions("close")}>
                  ✕
                </button>
              )}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(80px, 1fr))", gap: 8, maxHeight: 360, overflowY: "auto", padding: "4px 0" }}>
              {uploadTracker.map((file, i) => (
                <div key={i} style={{ position: "relative", borderRadius: 6, overflow: "hidden", aspectRatio: "1", background: "#f5f5f4" }}>
                  <img src={file.thumbnail} alt={file.name} style={{ width: "100%", height: "100%", objectFit: "cover", opacity: file.status === "uploading" ? 0.5 : file.status === "error" ? 0.3 : 1, transition: "opacity 0.3s" }} />
                  <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {file.status === "uploading" && (
                      <Loader2 size={20} className="animate-spin" style={{ color: "#016D75" }} />
                    )}
                    {file.status === "done" && (
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="11" fill="#16a34a" />
                        <path d="M7 12.5l3 3 7-7" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                    {file.status === "error" && (
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="11" fill="#dc2626" />
                        <path d="M8 8l8 8M16 8l-8 8" stroke="white" strokeWidth="2" strokeLinecap="round" />
                      </svg>
                    )}
                  </div>
                  {file.status === "error" && file.error && (
                    <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, padding: "2px 4px", background: "rgba(220,38,38,0.85)", fontSize: 9, color: "white", lineHeight: 1.2, textAlign: "center" }}>
                      {tUpload("failed")}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {isUploading && (
              <div style={{ marginTop: 12, height: 3, background: "#e5e5e4", borderRadius: 2, overflow: "hidden" }}>
                <div style={{
                  height: "100%",
                  background: "#016D75",
                  borderRadius: 2,
                  width: `${Math.round((uploadTracker.filter(f => f.status === "done" || f.status === "error").length / uploadTracker.length) * 100)}%`,
                  transition: "width 0.3s ease",
                }} />
              </div>
            )}
          </div>
        </div>
      )}


    </div>
  )
}
