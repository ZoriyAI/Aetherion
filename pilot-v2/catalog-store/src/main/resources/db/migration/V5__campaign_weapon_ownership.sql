INSERT INTO campaign_verbs(verb) VALUES ('GEAR');

-- Facts are derived from immutable images; old images omitted held and meant true.
-- A missing owner in a historical opaque image remains unknown, never a guessed hero.
CREATE VIEW campaign_weapon_image_facts AS
SELECT v.version_pk,
    CASE WHEN json_valid(v.state) THEN json_type(v.state, '$.owner') END AS owner_type,
    CASE WHEN json_valid(v.state) THEN json_type(v.state, '$.held') END AS held_type,
    CASE WHEN json_valid(v.state) THEN (
        SELECT h.object_pk FROM campaign_objects h JOIN campaign_object_kinds hk USING(kind_pk)
        WHERE h.game_pk = o.game_pk AND hk.kind = 'HERO'
          AND h.object_key = json_extract(v.state, '$.owner')
    ) END AS owner_object_pk,
    CASE WHEN json_valid(v.state) AND json_type(v.state, '$.owner') = 'text' THEN
        CASE json_type(v.state, '$.held') WHEN 'false' THEN 0 WHEN 'true' THEN 1
            ELSE CASE WHEN json_type(v.state, '$.held') IS NULL THEN 1 END END
    END AS held
FROM campaign_object_versions v JOIN campaign_objects o USING(object_pk)
JOIN campaign_object_kinds k USING(kind_pk) WHERE k.kind = 'WEAPON';

CREATE TABLE campaign_weapon_states (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    owner_object_pk INTEGER REFERENCES campaign_objects(object_pk),
    held INTEGER CHECK(held IN (0, 1)),
    CHECK((owner_object_pk IS NULL AND held IS NULL) OR (owner_object_pk IS NOT NULL AND held IS NOT NULL))
) STRICT;

CREATE TRIGGER campaign_weapon_state_matches_image BEFORE INSERT ON campaign_weapon_states
BEGIN
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_weapon_image_facts f WHERE f.version_pk = NEW.version_pk
          AND f.owner_object_pk IS NEW.owner_object_pk AND f.held IS NEW.held
          AND (f.owner_type IS NULL OR (f.owner_type = 'text' AND f.owner_object_pk IS NOT NULL
              AND (f.held_type IS NULL OR f.held_type IN ('true', 'false'))))
    ) THEN RAISE(ABORT, 'weapon ownership must match image and a HERO in the same game') END;
END;

INSERT INTO campaign_weapon_states(version_pk, owner_object_pk, held)
SELECT version_pk, owner_object_pk, held FROM campaign_weapon_image_facts;

CREATE TRIGGER project_campaign_weapon_state AFTER INSERT ON campaign_object_versions
WHEN (SELECT k.kind FROM campaign_objects o JOIN campaign_object_kinds k USING(kind_pk)
      WHERE o.object_pk = NEW.object_pk) = 'WEAPON'
BEGIN
    INSERT INTO campaign_weapon_states(version_pk, owner_object_pk, held)
    SELECT version_pk, owner_object_pk, held FROM campaign_weapon_image_facts WHERE version_pk = NEW.version_pk;
END;

CREATE TRIGGER immutable_campaign_weapon_states_update BEFORE UPDATE ON campaign_weapon_states
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_weapon_states_delete BEFORE DELETE ON campaign_weapon_states
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE VIEW campaign_weapon_ownership_trail AS
SELECT t.*, h.object_key AS owner_key, w.owner_object_pk, w.held,
    (SELECT e.revision FROM campaign_object_versions next JOIN campaign_events e USING(event_pk)
     WHERE next.previous_version_pk = t.version_pk) AS until_revision
FROM campaign_object_trail t JOIN campaign_weapon_states w USING(version_pk)
LEFT JOIN campaign_objects h ON h.object_pk = w.owner_object_pk;
