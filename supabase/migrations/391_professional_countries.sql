-- Land als keuze op /professionals, zoals op /projects (migratie 385).
--
-- 1. Eén schrijfwijze voor Nederland. search_professionals filtert op de
--    exacte landnaam (searchable_country); 76 bedrijven stonden als
--    "Nederland", de rest als "Netherlands".
update public.companies set country = 'Netherlands' where country = 'Nederland';
select public.refresh_all_materialized_views();

-- 2. De landen met zichtbare bedrijven, met aantallen: voor de landkeuze in
--    de breadcrumb (bezoekers vanaf 50 per land, admins elk land).
create or replace function public.get_professional_countries()
returns table(country text, companies integer)
language sql stable security definer set search_path to 'public'
as $$
  select m.company_country, count(distinct m.company_id)::integer
  from public.mv_professional_summary m
  where m.company_country is not null and trim(m.company_country) <> ''
  group by 1
  order by 2 desc;
$$;
grant execute on function public.get_professional_countries() to anon, authenticated;
