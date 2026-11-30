-- Het soort project van een kandidaat (migratie 380), gelezen tijdens het
-- inventariseren: alles wordt opgehaald, de kiezer vinkt alleen woningen
-- vooraf aan en filtert op soort.
alter table company_project_candidates
  add column if not exists kind text
  check (kind in ('residential', 'hospitality', 'office', 'retail', 'public', 'other'));
