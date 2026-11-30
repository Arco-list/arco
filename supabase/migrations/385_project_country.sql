-- Land als tweede as naast sector: buitenlandse projecten (van Nederlandse
-- bureaus) staan gewoon in de woonfeed, en de breadcrumb kiest het land.
--
--   projects.country_code     ISO 3166-1 alpha-2 (NL, BE, ES). De import
--                             zet hem uit de geocodering; address_country
--                             stond overal op zijn standaard 'Netherlands'.
--   project_search_documents  krijgt country_code (achteraan toegevoegd).
--   get_project_locations()   plaatsen en provincies per land, met aantallen,
--                             voor de breadcrumb en het locatiefilter.
--
-- Uitgevoerd in drie delen (schema, weergave, terugvulling): de Supabase-
-- koppeling weigerde de update over alle rijen. De terugvulling raakte
-- twee projecten (Maaseik → BE, Dubai → AE); de rest is NL via de default.

alter table public.projects
  add column if not exists country_code text not null default 'NL'
  check (country_code ~ '^[A-Z]{2}$');
create index if not exists projects_country_code_idx on public.projects (country_code) where country_code <> 'NL';

-- Terugvullen uit het geformatteerde adres van Google; zonder adres: NL.
update public.projects set country_code = case
  when address_formatted ~* '(belgium|belgië|belgie)\s*$' then 'BE'
  when address_formatted ~* '(germany|deutschland|duitsland)\s*$' then 'DE'
  when address_formatted ~* '(france|frankrijk)\s*$' then 'FR'
  when address_formatted ~* '(spain|españa|spanje)\s*$' then 'ES'
  when address_formatted ~* '(italy|italia|italië)\s*$' then 'IT'
  when address_formatted ~* '(portugal)\s*$' then 'PT'
  when address_formatted ~* '(switzerland|schweiz|suisse|zwitserland)\s*$' then 'CH'
  when address_formatted ~* '(austria|österreich|oostenrijk)\s*$' then 'AT'
  when address_formatted ~* '(united kingdom|uk)\s*$' then 'GB'
  when address_formatted ~* '(united arab emirates)\s*$' then 'AE'
  when address_formatted ~* '(united states|usa)\s*$' then 'US'
  else 'NL' end;
update public.projects set address_country = case country_code
  when 'NL' then 'Netherlands' when 'BE' then 'Belgium' when 'DE' then 'Germany' when 'FR' then 'France'
  when 'ES' then 'Spain' when 'IT' then 'Italy' when 'PT' then 'Portugal' when 'CH' then 'Switzerland'
  when 'AT' then 'Austria' when 'GB' then 'United Kingdom' when 'AE' then 'United Arab Emirates'
  when 'US' then 'United States' else address_country end;

create or replace view public.project_search_documents as
 SELECT doc.id, doc.title, doc.description, doc.translations, doc.location, doc.project_type, doc.building_type,
    doc.style_preferences, doc.features, doc.is_featured, doc.likes_count, doc.views_count, doc.status, doc.slug,
    doc.project_year, doc.client_first_name, doc.client_last_name, doc.client_avatar, doc.primary_photo_url,
    doc.primary_photo_alt, doc.primary_category, doc.primary_category_slug, doc.primary_category_icon,
    doc.primary_category_color, doc.photo_count, doc.created_at, doc.updated_at, doc.search_vector, doc.credited_count,
    row_number() OVER (PARTITION BY doc.is_featured, (COALESCE(doc.project_type, 'other'::text)) ORDER BY doc.credited_count DESC, (COALESCE(doc.views_count, 0)) DESC, doc.created_at DESC)::integer AS scope_rotation,
    pr.address_city, pr.address_region, pr.kind, pr.parent_project_id, pr.primary_space_id,
    sp.slug AS primary_space_slug,
    pr.country_code
   FROM ( SELECT p.id, p.title, p.description, p.translations, p.location, p.project_type, p.building_type,
            p.style_preferences, p.features, p.is_featured, p.likes_count, p.views_count, p.status, p.slug,
            p.project_year, p.client_first_name, p.client_last_name, p.client_avatar, p.primary_photo_url,
            p.primary_photo_alt, p.primary_category, p.primary_category_slug, p.primary_category_icon,
            p.primary_category_color, p.photo_count, p.created_at, p.updated_at, p.search_vector,
            ( SELECT count(*)::integer AS count FROM project_professionals pp
                  WHERE pp.project_id = p.id AND (pp.status = ANY (ARRAY['live_on_page'::professional_project_status, 'listed'::professional_project_status]))) AS credited_count
           FROM ( SELECT mv.id, mv.title, mv.description, mv.translations, mv.location, mv.project_type, mv.building_type,
                    mv.style_preferences, mv.features, mv.is_featured, mv.likes_count, mv.views_count, mv.status, mv.slug,
                    mv.project_year, mv.client_first_name, mv.client_last_name, mv.client_avatar, mv.primary_photo_url,
                    mv.primary_photo_alt, mv.primary_category, mv.primary_category_slug, mv.primary_category_icon,
                    mv.primary_category_color, mv.photo_count, mv.created_at, mv.updated_at,
                    to_tsvector('simple'::regconfig, TRIM(BOTH ' '::text FROM concat_ws(' '::text, mv.title, mv.slug, mv.description, mv.location, mv.primary_category, mv.primary_category_slug, mv.project_type, mv.building_type, array_to_string(COALESCE(mv.style_preferences, ARRAY[]::text[]), ' '::text), array_to_string(COALESCE(mv.features, ARRAY[]::text[]), ' '::text)))) AS search_vector
                   FROM mv_project_summary mv) p) doc
     JOIN projects pr ON pr.id = doc.id AND pr.sector = 'residential'
     LEFT JOIN spaces sp ON sp.id = pr.primary_space_id;

create or replace function public.get_project_locations()
returns table(country_code text, region text, city text, projects integer)
language sql stable security definer set search_path to 'public'
as $$
  select p.country_code, nullif(trim(p.address_region), ''), nullif(trim(p.address_city), ''), count(*)::integer
  from public.projects p
  where p.status = 'published' and p.sector = 'residential'
  group by 1, 2, 3
  order by 1, 3;
$$;
grant execute on function public.get_project_locations() to anon, authenticated;
