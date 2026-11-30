-- Foto of render: Claude bekijkt het beeld van elke gevonden kandidaat aan
-- het eind van de inventarisatie (lib/company-projects/pipeline.ts, stap
-- checking_images). De keuzepop-up toont "Render" op het beeld en vinkt
-- renders niet vooraf aan: Arco toont gerealiseerd werk.
--   photo    een foto van een gebouwd project
--   render   een visualisatie (3D-render, impressie, maquette)
--   unknown  niet te zeggen, of het beeld kon niet gelezen worden
--   null     nog niet bekeken
alter table public.company_project_candidates
  add column if not exists imagery text check (imagery in ('photo', 'render', 'unknown'));
