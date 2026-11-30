-- Arco Public krijgt de discoverpagina van Arco (/public/projects): dezelfde
-- filterbalk, breadcrumb en kaarten, op de public projecten.
--
-- project_public_documents: de tegenhanger van project_search_documents
-- (wonen), met dezelfde kolommen, voor sector = 'public'.
create or replace view public.project_public_documents as
 select d.id, d.title, d.description, d.translations, d.location, d.project_type, d.building_type, d.style_preferences, d.features, d.is_featured, d.likes_count, d.views_count, d.status, d.slug, d.project_year, d.client_first_name, d.client_last_name, d.client_avatar, d.primary_photo_url, d.primary_photo_alt, d.primary_category, d.primary_category_slug, d.primary_category_icon, d.primary_category_color, d.photo_count, d.created_at, d.updated_at, d.search_vector, d.credited_count, d.scope_rotation, d.address_city, d.address_region, d.kind, d.parent_project_id, d.primary_space_id, d.primary_space_slug, d.country_code
   from public.project_documents d
  where d.sector = 'public';
grant select on public.project_public_documents to anon, authenticated;

-- Plaatsen en provincies per land, per sector. Een nieuwe naam in plaats van
-- een parameter op get_project_locations(): een tweede variant met een
-- standaardwaarde maakt de aanroep zonder argumenten dubbelzinnig.
create or replace function public.get_project_locations_for(p_sector text)
returns table(country_code text, region text, city text, projects integer)
language sql stable security definer set search_path to 'public'
as $$
  select p.country_code, nullif(trim(p.address_region), ''), nullif(trim(p.address_city), ''), count(*)::integer
  from public.projects p
  where p.status = 'published' and p.sector = p_sector
  group by 1, 2, 3
  order by 1, 3;
$$;
grant execute on function public.get_project_locations_for(text) to anon, authenticated;
