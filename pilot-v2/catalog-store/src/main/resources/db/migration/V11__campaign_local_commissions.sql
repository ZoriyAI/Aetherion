INSERT INTO campaign_object_kinds(kind) VALUES ('WORK_ORDER'), ('WORK_RESULT');

CREATE TABLE campaign_work_durations (
    duration_pk INTEGER PRIMARY KEY,
    minutes INTEGER NOT NULL UNIQUE CHECK(minutes IN (1, 10, 30, 60))
) STRICT;
INSERT INTO campaign_work_durations(minutes) VALUES (1), (10), (30), (60);
CREATE TABLE campaign_work_statuses (
    status_pk INTEGER PRIMARY KEY,
    status TEXT NOT NULL UNIQUE CHECK(status IN ('DONE', 'INTERRUPTED'))
) STRICT;
INSERT INTO campaign_work_statuses(status) VALUES ('DONE'), ('INTERRUPTED');

-- Existing object parents own hire/order provenance; no duplicate mutable identities.
CREATE TABLE campaign_work_orders (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    recipient_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk),
    minute INTEGER NOT NULL CHECK(minute >= 0),
    duration_pk INTEGER NOT NULL REFERENCES campaign_work_durations(duration_pk)
) STRICT;
CREATE TABLE campaign_work_results (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    minute INTEGER NOT NULL CHECK(minute >= 0),
    status_pk INTEGER NOT NULL REFERENCES campaign_work_statuses(status_pk)
) STRICT;

-- Keep the commission join graph shallow: chaining the public history trails exceeds
-- SQLite's 64-table join limit once both hire and preceding result are expanded.
CREATE VIEW campaign_work_hire_facts AS
SELECT hire.object_pk, hire.game_pk, hv.event_pk, hv.ordinal, h.minute,
    contact.client_object_pk, client.object_key AS client_key,
    witness.object_pk AS witness_object_pk, witness.object_key AS witness_key,
    witness.parent_object_pk AS place_object_pk,
    json_extract(cv.state, '$.person') AS person, json_extract(cv.state, '$.work') AS work,
    json_extract(cv.state, '$.asset') AS asset
FROM campaign_hires h JOIN campaign_object_versions hv USING(version_pk)
JOIN campaign_objects hire ON hire.object_pk = hv.object_pk
JOIN campaign_object_versions cv ON cv.object_pk = hire.parent_object_pk
JOIN campaign_service_contacts contact ON contact.version_pk = cv.version_pk
JOIN campaign_objects co ON co.object_pk = cv.object_pk
JOIN campaign_objects witness ON witness.object_pk = co.parent_object_pk
JOIN campaign_objects client ON client.object_pk = contact.client_object_pk;

CREATE VIEW campaign_work_order_image_facts AS
SELECT t.*, o.parent_object_pk, o.first_event_pk, e.verb, e.operation, e.seat, e.world_minute,
    (SELECT r.object_pk FROM campaign_objects r JOIN campaign_object_kinds k USING(kind_pk)
     WHERE r.game_pk = t.game_pk AND k.kind = 'RESIDENT'
       AND r.object_key = json_extract(t.state, '$.recipient')) AS recipient_object_pk,
    (SELECT duration_pk FROM campaign_work_durations WHERE minutes = json_extract(t.state, '$.minutes')) AS duration_pk
FROM campaign_object_trail t JOIN campaign_objects o USING(object_pk)
JOIN campaign_event_trail e USING(event_pk) WHERE t.kind = 'WORK_ORDER';

CREATE TRIGGER campaign_work_order_matches_image BEFORE INSERT ON campaign_work_orders
BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM campaign_work_orders WHERE version_pk = NEW.version_pk)
        THEN RAISE(ABORT, 'immutable campaign history') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_work_order_image_facts f
        JOIN campaign_work_hire_facts h ON h.object_pk = f.parent_object_pk AND h.game_pk = f.game_pk
        JOIN campaign_objects provider ON provider.object_pk = h.witness_object_pk
        JOIN campaign_objects recipient ON recipient.object_pk = f.recipient_object_pk AND recipient.game_pk = f.game_pk
        JOIN campaign_work_durations d ON d.duration_pk = NEW.duration_pk
        WHERE f.version_pk = NEW.version_pk AND f.previous_version_pk IS NULL AND f.event_pk = f.first_event_pk
          AND f.basis IS NULL AND f.verb IN ('CONFIRM', 'IMPORT')
          AND length(f.object_key) = 37 AND substr(f.object_key, 1, 5) = 'work:'
          AND substr(f.object_key, 6) NOT GLOB '*[^0-9a-f]*'
          AND (f.verb = 'IMPORT' OR f.object_key = 'work:' || f.operation)
          AND (f.verb = 'IMPORT' OR h.client_key = 'hero:' || f.seat)
          AND (h.event_pk < f.event_pk OR f.verb = 'IMPORT' AND h.event_pk = f.event_pk AND h.ordinal < f.ordinal)
          AND json_type(f.state, '$.recipient') = 'text' AND f.recipient_object_pk = NEW.recipient_object_pk
          AND recipient.parent_object_pk = provider.parent_object_pk
          AND json_type(f.state, '$.minute') = 'integer' AND typeof(json_extract(f.state, '$.minute')) = 'integer'
          AND json_extract(f.state, '$.minute') = NEW.minute
          AND json_type(f.state, '$.minutes') = 'integer' AND typeof(json_extract(f.state, '$.minutes')) = 'integer'
          AND f.duration_pk = NEW.duration_pk AND json_extract(f.state, '$.minutes') = d.minutes
          AND (SELECT count(*) FROM json_each(f.state)) = 3
          AND NEW.minute >= h.minute AND NEW.minute - h.minute <= 1440 - d.minutes
          AND NEW.minute <= 9223372036854775807 - d.minutes
          AND (f.verb = 'IMPORT' OR f.world_minute IS NULL OR NEW.minute = f.world_minute)
          AND (SELECT state FROM campaign_object_versions r WHERE r.object_pk = recipient.object_pk
               AND (r.event_pk < f.event_pk OR f.verb = 'IMPORT' AND r.event_pk = f.event_pk AND r.ordinal < f.ordinal)
               ORDER BY r.version_pk DESC LIMIT 1) IS NOT NULL
          AND (SELECT state FROM campaign_object_versions p WHERE p.object_pk = provider.parent_object_pk
               AND (p.event_pk < f.event_pk OR f.verb = 'IMPORT' AND p.event_pk = f.event_pk AND p.ordinal < f.ordinal)
               ORDER BY p.version_pk DESC LIMIT 1) IS NOT NULL
          AND (f.verb = 'IMPORT' OR (
              SELECT CASE WHEN hero.state IS NULL THEN 0
                  WHEN json_type(hero.state, '$.place') IS NULL AND (
                      SELECT object_key FROM campaign_objects WHERE object_pk = provider.parent_object_pk
                  ) = 'place:opening' THEN 1
                  WHEN hp.place_object_pk = provider.parent_object_pk THEN 1 ELSE 0 END
              FROM campaign_object_versions hero LEFT JOIN campaign_hero_places hp USING(version_pk)
              WHERE hero.object_pk = h.client_object_pk AND hero.event_pk < f.event_pk
              ORDER BY hero.version_pk DESC LIMIT 1
          ) = 1)
          AND NOT EXISTS (
              SELECT 1 FROM campaign_work_orders prior JOIN campaign_object_versions pv USING(version_pk)
              JOIN campaign_objects po ON po.object_pk = pv.object_pk
              JOIN campaign_work_durations pd USING(duration_pk)
              WHERE po.parent_object_pk = h.object_pk AND (
                  prior.minute + pd.minutes > NEW.minute OR NOT EXISTS (
                      SELECT 1 FROM campaign_work_results done JOIN campaign_object_versions dv USING(version_pk)
                      JOIN campaign_objects result ON result.object_pk = dv.object_pk
                      WHERE result.parent_object_pk = po.object_pk
                        AND (dv.event_pk < f.event_pk OR f.verb = 'IMPORT'
                             AND dv.event_pk = f.event_pk AND dv.ordinal < f.ordinal)
                  )
              )
          )
    ) THEN RAISE(ABORT, 'work order must match confirmed personal hire, local recipient and free contracted time') END;
END;

CREATE TRIGGER project_campaign_work_order AFTER INSERT ON campaign_object_versions
WHEN EXISTS (SELECT 1 FROM campaign_work_order_image_facts WHERE version_pk = NEW.version_pk)
BEGIN
    SELECT CASE WHEN NEW.previous_version_pk IS NOT NULL
        THEN RAISE(ABORT, 'work order has exactly one immutable version') END;
    INSERT INTO campaign_work_orders(version_pk, recipient_object_pk, minute, duration_pk)
    SELECT version_pk, recipient_object_pk, json_extract(state, '$.minute'), duration_pk
    FROM campaign_work_order_image_facts WHERE version_pk = NEW.version_pk;
END;

CREATE VIEW campaign_work_result_image_facts AS
SELECT t.*, o.parent_object_pk, o.first_event_pk, e.verb, e.operation, e.seat, e.world_minute,
    (SELECT status_pk FROM campaign_work_statuses WHERE status = json_extract(t.state, '$.status')) AS status_pk
FROM campaign_object_trail t JOIN campaign_objects o USING(object_pk)
JOIN campaign_event_trail e USING(event_pk) WHERE t.kind = 'WORK_RESULT';

CREATE TRIGGER campaign_work_result_matches_image BEFORE INSERT ON campaign_work_results
BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM campaign_work_results WHERE version_pk = NEW.version_pk)
        THEN RAISE(ABORT, 'immutable campaign history') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_work_result_image_facts f
        JOIN campaign_work_order_trail w ON w.object_pk = f.parent_object_pk AND w.game_pk = f.game_pk
        WHERE f.version_pk = NEW.version_pk AND f.previous_version_pk IS NULL AND f.event_pk = f.first_event_pk
          AND f.basis IS NULL AND f.object_key = 'result:' || substr(w.object_key, 6)
          AND (w.event_pk < f.event_pk OR f.verb = 'IMPORT' AND w.event_pk = f.event_pk AND w.ordinal < f.ordinal)
          AND json_type(f.state, '$.minute') = 'integer' AND typeof(json_extract(f.state, '$.minute')) = 'integer'
          AND json_extract(f.state, '$.minute') = NEW.minute AND NEW.minute = w.minute + w.minutes
          AND json_type(f.state, '$.status') = 'text' AND f.status_pk = NEW.status_pk
          AND (SELECT count(*) FROM json_each(f.state)) = 2
          AND (f.verb = 'IMPORT' OR f.world_minute IS NULL OR NEW.minute <= f.world_minute)
    ) THEN RAISE(ABORT, 'work result must match its immutable same-game order and scheduled end') END;
END;

CREATE TRIGGER project_campaign_work_result AFTER INSERT ON campaign_object_versions
WHEN EXISTS (SELECT 1 FROM campaign_work_result_image_facts WHERE version_pk = NEW.version_pk)
BEGIN
    SELECT CASE WHEN NEW.previous_version_pk IS NOT NULL
        THEN RAISE(ABORT, 'work result has exactly one immutable version') END;
    INSERT INTO campaign_work_results(version_pk, minute, status_pk)
    SELECT version_pk, json_extract(state, '$.minute'), status_pk
    FROM campaign_work_result_image_facts WHERE version_pk = NEW.version_pk;
END;

CREATE VIEW campaign_work_order_trail AS
SELECT t.*, t.parent_key AS hire_key, o.parent_object_pk AS hire_object_pk,
    h.client_key, h.client_object_pk, h.witness_key, h.witness_object_pk, h.person, h.work, h.asset,
    recipient.object_key AS recipient_key, w.recipient_object_pk,
    place.object_key AS place_key, place.object_pk AS place_object_pk, w.minute, d.minutes
FROM campaign_work_orders w JOIN campaign_object_trail t USING(version_pk) JOIN campaign_objects o USING(object_pk)
JOIN campaign_work_hire_facts h ON h.object_pk = o.parent_object_pk AND h.game_pk = t.game_pk
JOIN campaign_objects recipient ON recipient.object_pk = w.recipient_object_pk
JOIN campaign_objects place ON place.object_pk = recipient.parent_object_pk
JOIN campaign_work_durations d USING(duration_pk);

CREATE VIEW campaign_work_result_trail AS
SELECT t.*, t.parent_key AS work_key, o.parent_object_pk AS work_object_pk,
    w.hire_key, w.hire_object_pk, w.client_key, w.client_object_pk,
    w.recipient_key, w.recipient_object_pk, w.place_key, w.place_object_pk, r.minute, s.status
FROM campaign_work_results r JOIN campaign_object_trail t USING(version_pk) JOIN campaign_objects o USING(object_pk)
JOIN campaign_work_order_trail w ON w.object_pk = o.parent_object_pk AND w.game_pk = t.game_pk
JOIN campaign_work_statuses s USING(status_pk);

CREATE TRIGGER immutable_campaign_work_orders_update BEFORE UPDATE ON campaign_work_orders
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_work_orders_delete BEFORE DELETE ON campaign_work_orders
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_work_results_update BEFORE UPDATE ON campaign_work_results
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_work_results_delete BEFORE DELETE ON campaign_work_results
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_work_durations_update BEFORE UPDATE ON campaign_work_durations
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_work_durations_delete BEFORE DELETE ON campaign_work_durations
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_work_durations_insert BEFORE INSERT ON campaign_work_durations
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_work_statuses_update BEFORE UPDATE ON campaign_work_statuses
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_work_statuses_delete BEFORE DELETE ON campaign_work_statuses
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_work_statuses_insert BEFORE INSERT ON campaign_work_statuses
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
