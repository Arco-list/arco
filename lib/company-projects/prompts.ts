import "server-only"

import { PIPELINE_MODEL, type BatchRequest } from "@/lib/collections/prompts"

/**
 * De twee vragen aan Claude bij het inventariseren van de projecten van een
 * bedrijf (lib/company-projects/pipeline), als batch-verzoeken zoals bij de
 * collecties van een merk.
 */

export const MAX_PORTFOLIO_PAGES = 20
export const PROJECT_KINDS = ["residential", "hotel", "restaurant-bar", "shop", "office", "wellness-sport", "culture-public", "other"] as const
export type ProjectKind = (typeof PROJECT_KINDS)[number]
const COUNTRY_RULE = `country: the ISO 3166-1 alpha-2 code of the country the project is in ("NL", "FR", "RU") when the page states it or the place makes it clear (Paris → FR, Moscow → RU, Amsterdam → NL), else null`
const KIND_RULE = `kind: what the project is — "residential" (houses, villas, apartments, holiday homes, private interiors, kitchens and gardens of homes), "hotel" (hotels, boutique hotels, resorts, B&Bs), "restaurant-bar" (restaurants, cafés, bars, clubs), "shop" (shops, showrooms, department stores, salons), "office" (offices, workplaces, studios, coworking), "wellness-sport" (spas, gyms, sports clubs, private clinics), "culture-public" (museums, galleries, schools, courthouses, ministries, government and healthcare buildings), "other" (anything else, or unclear)`
export const MAX_PROJECTS = 200

// ── 1. Welke pagina's tonen de projecten? ──────────────────────────────

export type PickedProjects = {
  overview_pages: string[]
  project_pages: Array<{ url: string; title: string; kind: ProjectKind; country: string | null }>
}
export const PICK_PROJECT_PAGES_SCHEMA = {
  type: "object",
  properties: {
    overview_pages: { type: "array", items: { type: "string" } },
    project_pages: {
      type: "array",
      items: {
        type: "object",
        properties: { url: { type: "string" }, title: { type: "string" }, kind: { type: "string", enum: [...PROJECT_KINDS] }, country: { type: ["string", "null"] } },
        required: ["url", "title", "kind", "country"],
        additionalProperties: false,
      },
    },
  },
  required: ["overview_pages", "project_pages"],
  additionalProperties: false,
} as const

export function pickProjectPagesRequest(customId: string, companyName: string, origin: string, urls: Array<{ url: string; title: string | null }>): BatchRequest {
  return {
    custom_id: customId,
    params: {
      model: PIPELINE_MODEL,
      max_tokens: 12000,
      output_config: { effort: "low", format: { type: "json_schema", schema: PICK_PROJECT_PAGES_SCHEMA } },
      messages: [{
        role: "user",
        content: `Below are pages from the website of "${companyName}" (${origin}), an architecture, interior design or building company. We want to list the company's own PROJECTS: the houses, interiors, kitchens, gardens or buildings it designed or built, each usually on its own page.

Return two lists:
- overview_pages: the pages that list the projects (portfolio, "projects", "work", "realisaties", "projecten", category pages such as "residential" or "interiors"). As few as cover the whole portfolio; one language version only — English if the site has it, else the main language.
- project_pages: the pages of individual projects that you can recognise from the list, with a clean title (the project's name as a reader would say it, e.g. "Villa Wassenaar" or "Penthouse Amsterdam": from the link title, else from the URL; no company name, no separators) its ${KIND_RULE}, and its ${COUNTRY_RULE} — both judged from the title and URL. One language version per project.

Do NOT include blog or news posts, services, team, about, contact, vacancies, products sold by the company, or legal pages.

At most ${MAX_PORTFOLIO_PAGES} overview pages and ${MAX_PROJECTS} project pages, URLs copied exactly from the list. Empty lists if none fit.

Pages (url | title):
${urls.map((u) => `${u.url}${u.title ? ` | ${u.title}` : ""}`).join("\n")}`,
      }],
    },
  }
}

// ── 2. Projecten op een overzichtspagina ───────────────────────────────

export type OverviewProject = { title: string; url: string; image_url: string | null; location: string | null; kind: ProjectKind | null; country: string | null }
export const PROJECT_OVERVIEW_SCHEMA = {
  type: "object",
  properties: {
    projects: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          url: { type: "string" },
          image_url: { type: ["string", "null"] },
          location: { type: ["string", "null"] },
          kind: { type: "string", enum: [...PROJECT_KINDS] },
          country: { type: ["string", "null"] },
        },
        required: ["title", "url", "image_url", "location", "kind", "country"],
        additionalProperties: false,
      },
    },
  },
  required: ["projects"],
  additionalProperties: false,
} as const

export function projectOverviewRequest(customId: string, companyName: string, pageUrl: string, text: string, images: string[]): BatchRequest {
  return {
    custom_id: customId,
    params: {
      model: PIPELINE_MODEL,
      max_tokens: 16000,
      output_config: { effort: "low", format: { type: "json_schema", schema: PROJECT_OVERVIEW_SCHEMA } },
      messages: [{
        role: "user",
        content: `Below is one page of the website of "${companyName}", an architecture, interior design or building company (text with [links](...) and ![images](...)), followed by every image URL found on the page. List the company's own PROJECTS shown on this page that have their own project page.

For each project:
- title: the project's name as a reader would say it ("Villa Wassenaar", "Penthouse Amsterdam"), normal capitalisation, without the company name;
- url: the absolute URL of the project's own page on this site (required — skip projects without one);
- image_url: the image that shows the project on this page — from the page text or, when the text has none next to it, from the image list (match on file name or position); the largest version available; or null;
- location: the town or city if the page states it, else null;
- ${KIND_RULE};
- ${COUNTRY_RULE}.

Do NOT include blog or news posts, services, team members, products, awards, press or navigation links. Keep the page order. At most ${MAX_PROJECTS}.

Page URL: ${pageUrl}

Page content:
${text}

Image URLs on the page:
${images.slice(0, 300).join("\n")}`,
      }],
    },
  }
}

// ── Foto of render (migratie 388) ─────────────────────────────────────

const IMAGERY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["imagery"],
  properties: { imagery: { type: "string", enum: ["photo", "render", "unsure"] } },
}

/**
 * Is het beeld van een kandidaat een foto van een gebouwd project of een
 * render? Eén beeld per kandidaat (het omslagbeeld). Bij twijfel "unsure":
 * een fout "render" verbergt een echt project, dus alleen bij duidelijke
 * kenmerken.
 */
export function imageryRequest(customId: string, image: { mediaType: string; data: string }): BatchRequest {
  return {
    custom_id: customId,
    params: {
      model: PIPELINE_MODEL,
      max_tokens: 200,
      output_config: { effort: "low", format: { type: "json_schema", schema: IMAGERY_SCHEMA } },
      messages: [{
        role: "user",
        content: [
          // Het beeld zelf (base64), geen URL: bij honderden tegelijk kon
          // Anthropic een derde van onze opslag-URL's niet downloaden.
          { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } },
          {
            type: "text",
            text: `This image is the cover image of a project on an architecture or interior design studio's website. Is it a PHOTOGRAPH of a built, real space, or a RENDER (computer visualisation, artist's impression, 3D model, physical scale model)?

Answer "render" only when it is clearly a visualisation: e.g. too-perfect CGI lighting and materials, cut-out people or trees, impossible cleanliness, rendering artefacts, sketch or model look. Answer "photo" for real photography, including professionally styled and retouched architectural photography. Answer "unsure" when you cannot tell.`,
          },
        ],
      }],
    },
  }
}
