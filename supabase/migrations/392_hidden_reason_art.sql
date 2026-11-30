-- Reden van verwijderen: "Kunst" erbij (art) — een kunstwerk of uniek stuk,
-- geen product van een merk (een sculpturale stoel, een schilderij).
alter table public.project_photo_detections drop constraint if exists project_photo_detections_hidden_reason_check;
alter table public.project_photo_detections add constraint project_photo_detections_hidden_reason_check
  check (hidden_reason in ('not_prominent', 'bespoke', 'not_carried', 'duplicate', 'wrong_box', 'not_high_end', 'art', 'other'));

-- "Kunst" zegt iets over dat ene object, niet over de soort (een stoel blijft
-- een soort die we voeren): telt niet mee voor het automatisch verbergen.
create or replace view public.detection_kind_review_stats
with (security_invoker = true) as
select
  kind_slug,
  count(*) filter (
    where review_status is not null and reviewed_by is not null
      and coalesce(hidden_reason, '') not in ('not_prominent', 'duplicate', 'wrong_box', 'not_high_end', 'art')
  ) as reviewed,
  count(*) filter (
    where review_status = 'hidden' and reviewed_by is not null
      and coalesce(hidden_reason, '') not in ('not_prominent', 'duplicate', 'wrong_box', 'not_high_end', 'art')
  ) as hidden
from public.project_photo_detections
where kind_slug is not null and source = 'ai'
group by kind_slug;
