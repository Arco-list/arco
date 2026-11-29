-- Merken die onze server weren (Nohrd: pagina én foto's 403 vanaf Vercel)
-- lezen we vanaf een eigen machine in. Met deze vlag zet de cron elke taak
-- van het merk om naar een lokale taak (state.runLocal) en slaat hem over;
-- `pnpm pipeline:local` voert ze uit. De pipeline zet de vlag zelf aan als
-- op de server geen enkele foto van een collectie te halen is.

alter table public.brands
  add column if not exists fetch_local boolean not null default false;

comment on column public.brands.fetch_local is
  'Collecties van dit merk lokaal inlezen (de server wordt geweerd); taken wachten op pnpm pipeline:local.';

update public.brands set fetch_local = true where domain = 'nohrd.com';
