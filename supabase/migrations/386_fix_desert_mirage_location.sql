-- "Woestijn Fata Morgana" (martijnveldman.com/desert-mirage): bij de import
-- als Dubai gegeocodeerd, daarna in de specificatiebalk op Amsterdam gezet.
-- Die kiezer schreef alleen plaats en (soms) provincie; adres, coördinaten
-- en regio bleven op Dubai staan, en migratie 385 las daaruit het land.
-- De kiezer schrijft nu de hele locatie; dit zet het project recht.
update public.projects
set country_code = 'NL', address_country = 'Netherlands', address_region = 'North Holland',
    address_formatted = 'Amsterdam, Netherlands', latitude = 52.3675734, longitude = 4.9041389
where id = '479c42c1-4a91-4542-a932-150dcaf1fed4';
