INSERT INTO campaign_object_kinds(kind) VALUES ('SERVICE_CONTACT'), ('HIRE');

CREATE TABLE campaign_service_rates (
    rate_pk INTEGER PRIMARY KEY,
    rate TEXT NOT NULL UNIQUE CHECK(rate IN ('SKILLED', 'UNTRAINED', 'FAVOR')),
    price_cp INTEGER NOT NULL CHECK(
        rate = 'SKILLED' AND price_cp = 200 OR rate = 'UNTRAINED' AND price_cp = 20 OR rate = 'FAVOR' AND price_cp = 0
    )
) STRICT;
INSERT INTO campaign_service_rates(rate, price_cp) VALUES ('SKILLED', 200), ('UNTRAINED', 20), ('FAVOR', 0);

-- Personal knowledge is normalized by client; the contact's existing parent is its witness.
CREATE TABLE campaign_service_contacts (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    client_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk),
    rate_pk INTEGER NOT NULL REFERENCES campaign_service_rates(rate_pk)
) STRICT;
-- The hire's existing parent is its contact. Price is the actual confirmed receipt image.
CREATE TABLE campaign_hires (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    minute INTEGER NOT NULL CHECK(minute >= 0),
    price_cp INTEGER NOT NULL CHECK(price_cp >= 0)
) STRICT;

CREATE VIEW campaign_service_contact_image_facts AS
SELECT t.*, o.parent_object_pk, o.first_event_pk, e.verb, e.operation, e.seat,
    (SELECT c.object_pk FROM campaign_objects c JOIN campaign_object_kinds k USING(kind_pk)
     WHERE c.game_pk = t.game_pk AND k.kind = 'HERO' AND c.object_key = json_extract(t.state, '$.client')) AS client_object_pk,
    (SELECT rate_pk FROM campaign_service_rates WHERE rate = json_extract(t.state, '$.rate')) AS rate_pk
FROM campaign_object_trail t JOIN campaign_objects o USING(object_pk)
JOIN campaign_event_trail e USING(event_pk)
WHERE t.kind = 'SERVICE_CONTACT';

CREATE TRIGGER campaign_service_contact_matches_image BEFORE INSERT ON campaign_service_contacts
BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM campaign_service_contacts WHERE version_pk = NEW.version_pk)
        THEN RAISE(ABORT, 'immutable campaign history') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_service_contact_image_facts f
        JOIN campaign_objects witness ON witness.object_pk = f.parent_object_pk
        JOIN campaign_object_kinds k ON k.kind_pk = witness.kind_pk
        WHERE f.version_pk = NEW.version_pk AND f.previous_version_pk IS NULL AND f.event_pk = f.first_event_pk
          AND f.basis IS NULL AND k.kind = 'RESIDENT' AND witness.game_pk = f.game_pk
          AND f.client_object_pk = NEW.client_object_pk AND f.rate_pk = NEW.rate_pk
          AND f.verb IN ('SPEAK', 'IMPORT')
          AND length(f.object_key) = 40 AND substr(f.object_key, 1, 8) = 'service:'
          AND substr(f.object_key, 9) NOT GLOB '*[^0-9a-f]*'
          AND (f.verb = 'IMPORT' OR f.object_key = 'service:' || f.operation)
          AND json_type(f.state, '$.client') = 'text'
          AND json_extract(f.state, '$.client') IN ('hero:p1', 'hero:p2', 'hero:p3', 'hero:p4')
          AND (f.verb = 'IMPORT' OR json_extract(f.state, '$.client') = 'hero:' || f.seat)
          AND json_type(f.state, '$.rate') = 'text' AND (SELECT count(*) FROM json_each(f.state)) = 5
          AND json_type(f.state, '$.person') = 'text' AND length(json_extract(f.state, '$.person')) <= 60
          AND length(trim(json_extract(f.state, '$.person'), char(9)||char(10)||char(11)||char(12)||char(13)||' ')) > 0
          AND instr(json_extract(f.state, '$.person'), char(0)) = 0
          AND json_type(f.state, '$.work') = 'text' AND length(json_extract(f.state, '$.work')) <= 120
          AND length(trim(json_extract(f.state, '$.work'), char(9)||char(10)||char(11)||char(12)||char(13)||' ')) > 0
          AND instr(json_extract(f.state, '$.work'), char(0)) = 0
          AND json_type(f.state, '$.asset') = 'text' AND length(json_extract(f.state, '$.asset')) <= 80
          AND instr(json_extract(f.state, '$.asset'), char(0)) = 0
          AND (json_extract(f.state, '$.rate') <> 'UNTRAINED' OR json_extract(f.state, '$.asset') = '')
          AND (SELECT state FROM campaign_object_versions c WHERE c.object_pk = NEW.client_object_pk
               AND (c.event_pk < f.event_pk OR f.verb = 'IMPORT' AND c.event_pk = f.event_pk AND c.ordinal < f.ordinal)
               ORDER BY c.version_pk DESC LIMIT 1) IS NOT NULL
          AND (SELECT state FROM campaign_object_versions r WHERE r.object_pk = witness.object_pk
               AND (r.event_pk < f.event_pk OR f.verb = 'IMPORT' AND r.event_pk = f.event_pk AND r.ordinal < f.ordinal)
               ORDER BY r.version_pk DESC LIMIT 1) IS NOT NULL
    ) THEN RAISE(ABORT, 'service contact must match one spoken image and its live same-game client and resident') END;
END;

CREATE TRIGGER project_campaign_service_contact AFTER INSERT ON campaign_object_versions
WHEN EXISTS (SELECT 1 FROM campaign_service_contact_image_facts WHERE version_pk = NEW.version_pk)
BEGIN
    SELECT CASE WHEN NEW.previous_version_pk IS NOT NULL
        THEN RAISE(ABORT, 'service contact has exactly one immutable version') END;
    INSERT INTO campaign_service_contacts(version_pk, client_object_pk, rate_pk)
    SELECT version_pk, client_object_pk, rate_pk FROM campaign_service_contact_image_facts WHERE version_pk = NEW.version_pk;
END;

CREATE VIEW campaign_hire_image_facts AS
SELECT t.*, o.parent_object_pk, o.first_event_pk, e.verb, e.operation, e.seat, e.world_minute
FROM campaign_object_trail t JOIN campaign_objects o USING(object_pk)
JOIN campaign_event_trail e USING(event_pk) WHERE t.kind = 'HIRE';

CREATE TRIGGER campaign_hire_matches_image BEFORE INSERT ON campaign_hires
BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM campaign_hires WHERE version_pk = NEW.version_pk)
        THEN RAISE(ABORT, 'immutable campaign history') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_hire_image_facts f
        JOIN campaign_service_contact_trail c ON c.object_pk = f.parent_object_pk AND c.game_pk = f.game_pk
        WHERE f.version_pk = NEW.version_pk AND f.previous_version_pk IS NULL AND f.event_pk = f.first_event_pk
          AND f.basis IS NULL AND f.verb IN ('CONFIRM', 'IMPORT')
          AND length(f.object_key) = 37 AND substr(f.object_key, 1, 5) = 'hire:'
          AND substr(f.object_key, 6) NOT GLOB '*[^0-9a-f]*'
          AND (f.verb = 'IMPORT' OR f.object_key = 'hire:' || f.operation)
          AND (f.verb = 'IMPORT' OR c.client_key = 'hero:' || f.seat)
          AND (c.event_pk < f.event_pk OR f.verb = 'IMPORT' AND c.event_pk = f.event_pk AND c.ordinal < f.ordinal)
          AND json_type(f.state, '$.minute') = 'integer' AND typeof(json_extract(f.state, '$.minute')) = 'integer'
          AND json_extract(f.state, '$.minute') = NEW.minute AND NEW.minute >= 0
          AND json_type(f.state, '$.priceCp') = 'integer' AND typeof(json_extract(f.state, '$.priceCp')) = 'integer'
          AND json_extract(f.state, '$.priceCp') = NEW.price_cp AND NEW.price_cp = c.price_cp
          AND (SELECT count(*) FROM json_each(f.state)) = 2
    ) THEN RAISE(ABORT, 'hire must match one confirmed image and its same-game personal contact rate') END;
END;

CREATE TRIGGER project_campaign_hire AFTER INSERT ON campaign_object_versions
WHEN EXISTS (SELECT 1 FROM campaign_hire_image_facts WHERE version_pk = NEW.version_pk)
BEGIN
    SELECT CASE WHEN NEW.previous_version_pk IS NOT NULL
        THEN RAISE(ABORT, 'hire has exactly one immutable version') END;
    INSERT INTO campaign_hires(version_pk, minute, price_cp)
    SELECT version_pk, json_extract(state, '$.minute'), json_extract(state, '$.priceCp')
    FROM campaign_hire_image_facts WHERE version_pk = NEW.version_pk;
END;

CREATE TRIGGER immutable_campaign_service_contacts_update BEFORE UPDATE ON campaign_service_contacts
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_service_contacts_delete BEFORE DELETE ON campaign_service_contacts
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_hires_update BEFORE UPDATE ON campaign_hires
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_hires_delete BEFORE DELETE ON campaign_hires
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_service_rates_update BEFORE UPDATE ON campaign_service_rates
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_service_rates_delete BEFORE DELETE ON campaign_service_rates
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_service_rates_insert BEFORE INSERT ON campaign_service_rates
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE VIEW campaign_service_contact_trail AS
SELECT t.*, t.parent_key AS witness_key, o.parent_object_pk AS witness_object_pk,
    client.object_key AS client_key, c.client_object_pk, r.rate, r.price_cp,
    json_extract(t.state, '$.person') AS person, json_extract(t.state, '$.work') AS work,
    json_extract(t.state, '$.asset') AS asset
FROM campaign_service_contacts c JOIN campaign_object_trail t USING(version_pk)
JOIN campaign_objects o USING(object_pk) JOIN campaign_objects client ON client.object_pk = c.client_object_pk
JOIN campaign_service_rates r USING(rate_pk);

CREATE VIEW campaign_hire_trail AS
SELECT t.*, t.parent_key AS contact_key, o.parent_object_pk AS contact_object_pk,
    c.client_key, c.client_object_pk, c.witness_key, c.witness_object_pk, c.person, c.work, c.asset, c.rate,
    h.minute, h.price_cp
FROM campaign_hires h JOIN campaign_object_trail t USING(version_pk) JOIN campaign_objects o USING(object_pk)
JOIN campaign_service_contact_trail c ON c.object_pk = o.parent_object_pk AND c.game_pk = t.game_pk;
