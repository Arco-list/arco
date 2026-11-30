-- arco public, stap 2: een project weet zelf of het wonen of public is.
--
--   projects.sector          'residential' (alles wat er was) of 'public'
--   project_search_documents de weergave achter discover, de homepage, de
--                            zoekfunctie en de bedrijfspagina toont alleen
--                            wonen. Eén plek, zodat geen lezer het vergeet;
--                            arco public krijgt later een eigen weergave.
--   kandidaten               de soort volgt de zes public projecttypes
--   types en ruimtes         de public rijen van migratie 383 gaan aan: de
--                            code die op sector filtert staat nu live.

alter table public.projects
  add column if not exists sector text not null default 'residential'
  check (sector in ('residential', 'public'));
create index if not exists projects_sector_idx on public.projects (sector) where sector <> 'residential';

create or replace view public.project_search_documents as
 SELECT doc.id,
    doc.title,
    doc.description,
    doc.translations,
    doc.location,
    doc.project_type,
    doc.building_type,
    doc.style_preferences,
    doc.features,
    doc.is_featured,
    doc.likes_count,
    doc.views_count,
    doc.status,
    doc.slug,
    doc.project_year,
    doc.client_first_name,
    doc.client_last_name,
    doc.client_avatar,
    doc.primary_photo_url,
    doc.primary_photo_alt,
    doc.primary_category,
    doc.primary_category_slug,
    doc.primary_category_icon,
    doc.primary_category_color,
    doc.photo_count,
    doc.created_at,
    doc.updated_at,
    doc.search_vector,
    doc.credited_count,
    row_number() OVER (PARTITION BY doc.is_featured, (COALESCE(doc.project_type, 'other'::text)) ORDER BY doc.credited_count DESC, (COALESCE(doc.views_count, 0)) DESC, doc.created_at DESC)::integer AS scope_rotation,
    pr.address_city,
    pr.address_region,
    pr.kind,
    pr.parent_project_id,
    pr.primary_space_id,
    sp.slug AS primary_space_slug
   FROM ( SELECT p.id,
            p.title,
            p.description,
            p.translations,
            p.location,
            p.project_type,
            p.building_type,
            p.style_preferences,
            p.features,
            p.is_featured,
            p.likes_count,
            p.views_count,
            p.status,
            p.slug,
            p.project_year,
            p.client_first_name,
            p.client_last_name,
            p.client_avatar,
            p.primary_photo_url,
            p.primary_photo_alt,
            p.primary_category,
            p.primary_category_slug,
            p.primary_category_icon,
            p.primary_category_color,
            p.photo_count,
            p.created_at,
            p.updated_at,
            p.search_vector,
            ( SELECT count(*)::integer AS count
                   FROM project_professionals pp
                  WHERE pp.project_id = p.id AND (pp.status = ANY (ARRAY['live_on_page'::professional_project_status, 'listed'::professional_project_status]))) AS credited_count
           FROM ( SELECT mv.id,
                    mv.title,
                    mv.description,
                    mv.translations,
                    mv.location,
                    mv.project_type,
                    mv.building_type,
                    mv.style_preferences,
                    mv.features,
                    mv.is_featured,
                    mv.likes_count,
                    mv.views_count,
                    mv.status,
                    mv.slug,
                    mv.project_year,
                    mv.client_first_name,
                    mv.client_last_name,
                    mv.client_avatar,
                    mv.primary_photo_url,
                    mv.primary_photo_alt,
                    mv.primary_category,
                    mv.primary_category_slug,
                    mv.primary_category_icon,
                    mv.primary_category_color,
                    mv.photo_count,
                    mv.created_at,
                    mv.updated_at,
                    to_tsvector('simple'::regconfig, TRIM(BOTH ' '::text FROM concat_ws(' '::text, mv.title, mv.slug, mv.description, mv.location, mv.primary_category, mv.primary_category_slug, mv.project_type, mv.building_type, array_to_string(COALESCE(mv.style_preferences, ARRAY[]::text[]), ' '::text), array_to_string(COALESCE(mv.features, ARRAY[]::text[]), ' '::text)))) AS search_vector
                   FROM mv_project_summary mv) p) doc
     JOIN projects pr ON pr.id = doc.id AND pr.sector = 'residential'
     LEFT JOIN spaces sp ON sp.id = pr.primary_space_id;

-- De soort van een kandidaat (migratie 381) volgt de zes projecttypes.
alter table public.company_project_candidates drop constraint if exists company_project_candidates_kind_check;
update public.company_project_candidates set kind = case kind
  when 'hospitality' then case when title ~* '(restaurant|bar|caf[eé]|bistro|brasserie)' then 'restaurant-bar' else 'hotel' end
  when 'retail' then 'shop'
  when 'public' then 'culture-public'
  else kind end
where kind in ('hospitality', 'retail', 'public');
alter table public.company_project_candidates add constraint company_project_candidates_kind_check
  check (kind in ('residential', 'hotel', 'restaurant-bar', 'shop', 'office', 'wellness-sport', 'culture-public', 'other'));

update public.categories set is_active = true where sector = 'public';
update public.spaces set is_active = true where sector = 'public';
