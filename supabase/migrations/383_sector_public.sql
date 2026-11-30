-- arco public: de sector van een projecttype of ruimte (lib/sector.ts).
--   residential  wonen (arco) — alles wat er al was
--   public       hotels, restaurants, winkels, kantoren, wellness, cultuur
--   both         ruimtes die in beide voorkomen
-- De woonkant leest alleen residential en both.
--
-- De nieuwe rijen komen INACTIEF binnen: de code die op sector filtert moet
-- eerst live staan, anders duiken Hotel en Lobby op in de woonfilters. Daarna
-- activeren in /admin/categories (of met de update onderaan).

alter table public.categories
  add column if not exists sector text not null default 'residential'
  check (sector in ('residential', 'public', 'both'));
alter table public.spaces
  add column if not exists sector text not null default 'residential'
  check (sector in ('residential', 'public', 'both'));

update public.spaces set sector = 'both' where slug in ('exterior', 'garden', 'wellness', 'terrace', 'other');

insert into public.categories (name, name_nl, slug, category_type, category_hierarchy, sector, is_active, sort_order)
select v.name, v.name_nl, v.slug, 'Project', 2, 'public', false, v.sort_order
from (values
  ('Hotel', 'Hotel', 'hotel', 21),
  ('Restaurant & bar', 'Restaurant & bar', 'restaurant-bar', 22),
  ('Shop', 'Winkel', 'shop', 23),
  ('Office', 'Kantoor', 'office', 24),
  ('Wellness & sport', 'Wellness & sport', 'wellness-sport', 25),
  ('Culture & public', 'Cultuur & publiek', 'culture-public', 26)
) as v(name, name_nl, slug, sort_order)
where not exists (select 1 from public.categories c where c.slug = v.slug);

-- Volgorde binnen public: Exterieur, dan deze zeven, dan Wellness, Tuin,
-- Terras, Overig (hun bestaande volgorde 8–13 blijft). sort_order is
-- gedeeld met de woonruimtes, dus de zeven krijgen 1,1 t/m 1,7 niet: ze
-- staan op 14–20 en de public-lijst sorteert op lib/sector (later).
insert into public.spaces (name, slug, icon_key, sector, is_active, sort_order)
select v.name, v.slug, 'other', 'public', false, v.sort_order
from (values
  ('Lobby', 'lobby', 14),
  ('Restaurant', 'restaurant', 15),
  ('Bar', 'bar', 16),
  ('Room', 'room', 17),
  ('Shop floor', 'shop-floor', 18),
  ('Workspace', 'workspace', 19),
  ('Meeting room', 'meeting-room', 20)
) as v(name, slug, sort_order)
where not exists (select 1 from public.spaces s where s.slug = v.slug);

-- Na de deploy:
-- update public.categories set is_active = true where sector = 'public';
-- update public.spaces set is_active = true where sector = 'public';
