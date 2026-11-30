-- Arco Public: de naam van de plek waar het project is — het hotel, het
-- restaurant, de winkel, het kantoor. Gekozen via Google Places in de editor
-- (naam, place_id, website), of als vrije tekst zonder place_id.
-- Bewust venue_* en niet client_*: client_id en client_first_name zijn het
-- account van de projecteigenaar.
alter table public.projects
  add column if not exists venue_name text,
  add column if not exists venue_place_id text,
  add column if not exists venue_website text;

-- Achteraan in de views, zodat bestaande kolommen hun plek houden.
create or replace view public.project_documents as
 SELECT doc.id, doc.title, doc.description, doc.translations, doc.location, doc.project_type, doc.building_type,
    doc.style_preferences, doc.features, doc.is_featured, doc.likes_count, doc.views_count, doc.status, doc.slug,
    doc.project_year, doc.client_first_name, doc.client_last_name, doc.client_avatar, doc.primary_photo_url,
    doc.primary_photo_alt, doc.primary_category, doc.primary_category_slug, doc.primary_category_icon,
    doc.primary_category_color, doc.photo_count, doc.created_at, doc.updated_at, doc.search_vector, doc.credited_count,
    row_number() OVER (PARTITION BY pr.sector, doc.is_featured, (COALESCE(doc.project_type, 'other'::text)) ORDER BY doc.credited_count DESC, (COALESCE(doc.views_count, 0)) DESC, doc.created_at DESC)::integer AS scope_rotation,
    pr.address_city, pr.address_region, pr.kind, pr.parent_project_id, pr.primary_space_id,
    sp.slug AS primary_space_slug,
    pr.country_code,
    pr.sector,
    pr.venue_name,
    pr.venue_website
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
     JOIN projects pr ON pr.id = doc.id
     LEFT JOIN spaces sp ON sp.id = pr.primary_space_id;

create or replace view public.project_public_documents as
 select d.id, d.title, d.description, d.translations, d.location, d.project_type, d.building_type, d.style_preferences, d.features, d.is_featured, d.likes_count, d.views_count, d.status, d.slug, d.project_year, d.client_first_name, d.client_last_name, d.client_avatar, d.primary_photo_url, d.primary_photo_alt, d.primary_category, d.primary_category_slug, d.primary_category_icon, d.primary_category_color, d.photo_count, d.created_at, d.updated_at, d.search_vector, d.credited_count, d.scope_rotation, d.address_city, d.address_region, d.kind, d.parent_project_id, d.primary_space_id, d.primary_space_slug, d.country_code,
    d.venue_name, d.venue_website
   from public.project_documents d
  where d.sector = 'public';
