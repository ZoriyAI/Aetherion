INSERT INTO campaign_object_kinds(kind) VALUES ('ROUTE'), ('AID');

-- No backfill: a missing place or journey in an old image remains unknown.
CREATE VIEW campaign_journey_image_facts AS
SELECT t.*, o.parent_object_pk, o.first_event_pk, e.verb,
    json_type(t.state, '$.place') AS place_type,
    (SELECT count(*) FROM json_each(t.state) WHERE key = 'place') AS place_fields,
    (SELECT p.object_pk FROM campaign_objects p JOIN campaign_object_kinds k USING(kind_pk)
     WHERE p.game_pk = t.game_pk AND k.kind = 'PLACE' AND p.object_key = json_extract(t.state, '$.place')) AS place_object_pk,
    (SELECT h.object_pk FROM campaign_objects h JOIN campaign_object_kinds k USING(kind_pk)
     WHERE h.game_pk = t.game_pk AND k.kind = 'HERO' AND h.object_key = json_extract(t.state, '$.helper')) AS helper_object_pk,
    (SELECT p.object_pk FROM campaign_objects p JOIN campaign_object_kinds k USING(kind_pk)
     WHERE p.game_pk = t.game_pk AND k.kind = 'PLACE' AND p.object_key = json_extract(t.state, '$.to')) AS to_object_pk
FROM campaign_object_trail t JOIN campaign_objects o USING(object_pk)
JOIN campaign_event_trail e USING(event_pk)
WHERE t.kind IN ('HERO', 'ROUTE', 'AID');

CREATE TABLE campaign_hero_places (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    place_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk)
) STRICT;
CREATE TRIGGER campaign_hero_place_matches_image BEFORE INSERT ON campaign_hero_places
BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM campaign_hero_places WHERE version_pk = NEW.version_pk)
        THEN RAISE(ABORT, 'immutable campaign history') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_journey_image_facts f WHERE f.version_pk = NEW.version_pk AND f.kind = 'HERO'
          AND f.place_type = 'text' AND f.place_fields = 1 AND f.place_object_pk = NEW.place_object_pk
          AND (SELECT state FROM campaign_object_versions p WHERE p.object_pk = f.place_object_pk
               AND (p.event_pk < f.event_pk OR p.event_pk = f.event_pk AND p.ordinal < f.ordinal)
               ORDER BY p.version_pk DESC LIMIT 1) IS NOT NULL
    ) THEN RAISE(ABORT, 'hero place must match image and a live PLACE in the same game') END;
END;

CREATE TABLE campaign_routes (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    to_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk),
    feet INTEGER NOT NULL CHECK(feet BETWEEN 300 AND 3000 AND feet % 300 = 0)
) STRICT;
CREATE TRIGGER campaign_route_matches_image BEFORE INSERT ON campaign_routes
BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM campaign_routes WHERE version_pk = NEW.version_pk)
        THEN RAISE(ABORT, 'immutable campaign history') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_journey_image_facts f
        JOIN campaign_objects origin ON origin.object_pk = f.parent_object_pk
        JOIN campaign_object_kinds k ON k.kind_pk = origin.kind_pk
        WHERE f.version_pk = NEW.version_pk AND f.kind = 'ROUTE' AND f.previous_version_pk IS NULL
          AND f.event_pk = f.first_event_pk AND f.verb IN ('CONFIRM', 'IMPORT')
          AND k.kind = 'PLACE' AND origin.game_pk = f.game_pk
          AND f.to_object_pk = NEW.to_object_pk AND f.to_object_pk <> f.parent_object_pk
          AND json_type(f.state, '$.to') = 'text' AND json_type(f.state, '$.feet') = 'integer'
          AND typeof(json_extract(f.state, '$.feet')) = 'integer'
          AND json_extract(f.state, '$.feet') = NEW.feet AND (SELECT count(*) FROM json_each(f.state)) = 2
          AND (SELECT state FROM campaign_object_versions p WHERE p.object_pk = f.parent_object_pk
               AND (p.event_pk < f.event_pk OR p.event_pk = f.event_pk AND p.ordinal < f.ordinal)
               ORDER BY p.version_pk DESC LIMIT 1) IS NOT NULL
          AND (SELECT state FROM campaign_object_versions p WHERE p.object_pk = f.to_object_pk
               AND (p.event_pk < f.event_pk OR p.event_pk = f.event_pk AND p.ordinal < f.ordinal)
               ORDER BY p.version_pk DESC LIMIT 1) IS NOT NULL
    ) THEN RAISE(ABORT, 'route must match initial confirmed image and two live same-game places') END;
END;

CREATE TABLE campaign_aids (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    helper_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk),
    place_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk)
) STRICT;
CREATE TRIGGER campaign_aid_matches_image BEFORE INSERT ON campaign_aids
BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM campaign_aids WHERE version_pk = NEW.version_pk)
        THEN RAISE(ABORT, 'immutable campaign history') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_journey_image_facts f
        JOIN campaign_objects recipient ON recipient.object_pk = f.parent_object_pk
        JOIN campaign_object_kinds k ON k.kind_pk = recipient.kind_pk
        WHERE f.version_pk = NEW.version_pk AND f.kind = 'AID' AND f.previous_version_pk IS NULL
          AND f.event_pk = f.first_event_pk AND f.verb IN ('CONFIRM', 'IMPORT')
          AND k.kind = 'RESIDENT' AND recipient.game_pk = f.game_pk
          AND recipient.parent_object_pk = f.place_object_pk
          AND f.place_object_pk = NEW.place_object_pk AND f.helper_object_pk = NEW.helper_object_pk
          AND f.place_type = 'text' AND f.place_fields = 1 AND json_type(f.state, '$.helper') = 'text'
          AND json_type(f.state, '$.words') = 'text' AND length(trim(json_extract(f.state, '$.words'))) > 0
          AND (SELECT count(*) FROM json_each(f.state)) = 3
          AND (SELECT state FROM campaign_object_versions p WHERE p.object_pk = f.place_object_pk
               AND (p.event_pk < f.event_pk OR f.verb = 'IMPORT' AND p.event_pk = f.event_pk AND p.ordinal < f.ordinal)
               ORDER BY p.version_pk DESC LIMIT 1) IS NOT NULL
          AND (SELECT state FROM campaign_object_versions r WHERE r.object_pk = recipient.object_pk
               AND (r.event_pk < f.event_pk OR f.verb = 'IMPORT' AND r.event_pk = f.event_pk AND r.ordinal < f.ordinal)
               ORDER BY r.version_pk DESC LIMIT 1) IS NOT NULL
          AND (SELECT hp.place_object_pk FROM campaign_object_versions h
               LEFT JOIN campaign_hero_places hp USING(version_pk)
               WHERE h.object_pk = f.helper_object_pk
                 AND (h.event_pk < f.event_pk OR f.verb = 'IMPORT' AND h.event_pk = f.event_pk AND h.ordinal < f.ordinal)
               ORDER BY h.version_pk DESC LIMIT 1) = f.place_object_pk
    ) THEN RAISE(ABORT, 'aid must match initial confirmed image and co-located live same-game helper and recipient') END;
END;

CREATE TRIGGER project_campaign_journey AFTER INSERT ON campaign_object_versions
WHEN EXISTS (SELECT 1 FROM campaign_journey_image_facts WHERE version_pk = NEW.version_pk)
BEGIN
    INSERT INTO campaign_hero_places(version_pk, place_object_pk)
    SELECT version_pk, place_object_pk FROM campaign_journey_image_facts
    WHERE version_pk = NEW.version_pk AND kind = 'HERO' AND place_type IS NOT NULL;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM campaign_journey_image_facts f
        JOIN campaign_object_versions first ON first.object_pk = f.object_pk AND first.previous_version_pk IS NULL
        WHERE f.version_pk = NEW.version_pk AND f.kind IN ('ROUTE', 'AID')
          AND f.previous_version_pk IS NOT NULL AND f.state IS NOT NULL AND f.state IS NOT first.state
    ) THEN RAISE(ABORT, 'route and aid provenance is immutable') END;
    INSERT INTO campaign_routes(version_pk, to_object_pk, feet)
    SELECT version_pk, to_object_pk, json_extract(state, '$.feet') FROM campaign_journey_image_facts
    WHERE version_pk = NEW.version_pk AND kind = 'ROUTE' AND previous_version_pk IS NULL;
    INSERT INTO campaign_aids(version_pk, helper_object_pk, place_object_pk)
    SELECT version_pk, helper_object_pk, place_object_pk FROM campaign_journey_image_facts
    WHERE version_pk = NEW.version_pk AND kind = 'AID' AND previous_version_pk IS NULL;
END;

CREATE TRIGGER immutable_campaign_hero_places_update BEFORE UPDATE ON campaign_hero_places
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_hero_places_delete BEFORE DELETE ON campaign_hero_places
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_routes_update BEFORE UPDATE ON campaign_routes
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_routes_delete BEFORE DELETE ON campaign_routes
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_aids_update BEFORE UPDATE ON campaign_aids
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_aids_delete BEFORE DELETE ON campaign_aids
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE VIEW campaign_route_trail AS
SELECT t.*, t.parent_key AS from_key, p.object_key AS to_key, r.to_object_pk, r.feet
FROM campaign_routes r JOIN campaign_object_trail t USING(version_pk)
JOIN campaign_objects p ON p.object_pk = r.to_object_pk;
CREATE VIEW campaign_aid_trail AS
SELECT t.*, t.parent_key AS recipient_key, h.object_key AS helper_key, p.object_key AS place_key,
    a.helper_object_pk, a.place_object_pk, json_extract(t.state, '$.words') AS words
FROM campaign_aids a JOIN campaign_object_trail t USING(version_pk)
JOIN campaign_objects h ON h.object_pk = a.helper_object_pk JOIN campaign_objects p ON p.object_pk = a.place_object_pk;
CREATE VIEW campaign_hero_place_trail AS
SELECT t.*, p.object_key AS place_key, hp.place_object_pk,
    (SELECT e.revision FROM campaign_object_versions next JOIN campaign_events e USING(event_pk)
     WHERE next.previous_version_pk = t.version_pk) AS until_revision
FROM campaign_hero_places hp JOIN campaign_object_trail t USING(version_pk)
JOIN campaign_objects p ON p.object_pk = hp.place_object_pk;
