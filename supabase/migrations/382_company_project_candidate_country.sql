-- Het land van een kandidaat (migratie 380), als ISO-code (NL, FR), gelezen
-- tijdens het inventariseren. De kiezer label projecten buiten het land van
-- het bedrijf als buitenland en vinkt die niet vooraf aan.
alter table company_project_candidates
  add column if not exists country text;
