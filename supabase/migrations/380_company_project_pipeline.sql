-- Projecten van een bedrijf inventariseren, zoals de collecties van een merk
-- (migratie 325), op de achtergrond (lib/company-projects/pipeline):
--
--   1. Inventariseren: de site in kaart, de portfolio-pagina's gelezen; wat
--      gevonden wordt komt als KANDIDAAT in company_project_candidates
--      (titel, link, één foto, plaats), nog geen project.
--   2. Na de keuze in /admin/companies haalt een importtaak de gekozen
--      kandidaten één voor één op met de gewone projectimport
--      (lib/projects/import-from-url): concept ("In progress"), het bedrijf
--      als eigenaar, dus meteen zichtbaar voor het bedrijf.
--
-- Cron: /api/cron/company-projects. Alleen de service-rol leest en schrijft:
-- RLS aan, geen policies.

create table if not exists company_project_jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  kind text not null check (kind in ('inventory', 'import')),
  -- inventory: queued → picking_pages → fetching_pages → reading_pages → storing_images → done
  -- import:    queued → working → done
  stage text not null default 'queued',
  progress_done integer not null default 0,
  progress_total integer not null default 0,
  state jsonb not null default '{}'::jsonb,
  error text,
  firecrawl_credits integer not null default 0,
  -- De admin die de taak startte: wordt projects.client_id bij de import.
  requested_by uuid references auth.users(id) on delete set null,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists company_project_jobs_active_idx on company_project_jobs (updated_at) where stage not in ('done', 'error');
create index if not exists company_project_jobs_company_idx on company_project_jobs (company_id, created_at desc);
alter table company_project_jobs enable row level security;

create table if not exists company_project_candidates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  title text not null,
  -- Zoals op de site (paden kunnen hoofdlettergevoelig zijn); vergeleken
  -- met projects.source_url in kleine letters en zonder slash aan het eind.
  url text not null,
  source_page_url text,
  location text,
  image_url text,
  source_image_url text,
  -- found: gevonden · chosen: gekozen, wacht op de import · imported · failed
  status text not null default 'found' check (status in ('found', 'chosen', 'imported', 'failed')),
  project_id uuid references projects(id) on delete set null,
  error text,
  created_at timestamptz not null default now(),
  unique (company_id, url)
);
create index if not exists company_project_candidates_company_idx on company_project_candidates (company_id, status);
alter table company_project_candidates enable row level security;

-- Sites die onze server weren: taken wachten op `pnpm pipeline:local`
-- (zoals brands.fetch_local, migratie 379).
alter table public.companies
  add column if not exists fetch_local boolean not null default false;
comment on column public.companies.fetch_local is
  'Projecten van dit bedrijf lokaal inventariseren (de server wordt geweerd); taken wachten op pnpm pipeline:local.';
