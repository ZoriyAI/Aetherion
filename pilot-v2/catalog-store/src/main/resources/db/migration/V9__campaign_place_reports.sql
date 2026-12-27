INSERT INTO campaign_object_kinds(kind) VALUES ('PLACE_REPORT');

CREATE TABLE campaign_place_report_sources (
    source_pk INTEGER PRIMARY KEY,
    source TEXT NOT NULL UNIQUE CHECK(source IN ('BEFORE', 'RETURN'))
) STRICT;
INSERT INTO campaign_place_report_sources(source) VALUES ('BEFORE'), ('RETURN');

-- A normalized projection of immutable version images, not invented past history.
-- The report object's existing parent FK is its witness; do not duplicate that identity.
CREATE TABLE campaign_place_reports (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    place_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk),
    source_pk INTEGER NOT NULL REFERENCES campaign_place_report_sources(source_pk),
    minute INTEGER NOT NULL
) STRICT;

CREATE VIEW campaign_place_report_image_facts AS
SELECT t.*, o.parent_object_pk, o.first_event_pk, e.verb, e.operation, e.world_minute,
    (SELECT p.object_pk FROM campaign_objects p JOIN campaign_object_kinds k USING(kind_pk)
     WHERE p.game_pk = t.game_pk AND k.kind = 'PLACE' AND p.object_key = json_extract(t.state, '$.place')) AS place_object_pk,
    (SELECT source_pk FROM campaign_place_report_sources WHERE source = json_extract(t.state, '$.source')) AS source_pk
FROM campaign_object_trail t JOIN campaign_objects o USING(object_pk)
JOIN campaign_event_trail e USING(event_pk)
WHERE t.kind = 'PLACE_REPORT';

CREATE TRIGGER campaign_place_report_matches_image BEFORE INSERT ON campaign_place_reports
BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM campaign_place_reports WHERE version_pk = NEW.version_pk)
        THEN RAISE(ABORT, 'immutable campaign history') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_place_report_image_facts f
        JOIN campaign_objects witness ON witness.object_pk = f.parent_object_pk
        JOIN campaign_object_kinds k ON k.kind_pk = witness.kind_pk
        JOIN campaign_place_report_sources s ON s.source_pk = NEW.source_pk
        WHERE f.version_pk = NEW.version_pk AND f.previous_version_pk IS NULL AND f.event_pk = f.first_event_pk
          AND f.basis IS NULL AND k.kind = 'RESIDENT' AND witness.game_pk = f.game_pk
          AND witness.parent_object_pk = f.place_object_pk AND f.place_object_pk = NEW.place_object_pk
          AND f.source_pk = NEW.source_pk
          AND substr(f.object_key, 1, 7) = 'report:' AND length(f.object_key) > 7
          AND (f.verb = 'IMPORT' OR f.object_key = 'report:' || f.operation)
          AND json_type(f.state, '$.place') = 'text' AND json_type(f.state, '$.minute') = 'integer'
          AND typeof(json_extract(f.state, '$.minute')) = 'integer' AND json_extract(f.state, '$.minute') = NEW.minute
          AND json_type(f.state, '$.source') = 'text' AND json_type(f.state, '$.account') = 'text'
          AND length(trim(json_extract(f.state, '$.account'))) BETWEEN 1 AND 220
          AND instr(json_extract(f.state, '$.account'), char(0)) = 0
          AND instr(json_extract(f.state, '$.opportunity'), char(0)) = 0
          AND json_type(f.state, '$.opportunity') = 'text' AND (SELECT count(*) FROM json_each(f.state)) = 5
          AND (
              s.source = 'BEFORE' AND f.verb IN ('ACCEPT', 'CONFIRM', 'IMPORT')
              AND json_extract(f.state, '$.opportunity') = ''
              AND (f.verb = 'IMPORT' OR f.world_minute IS NULL OR (
                  NEW.minute BETWEEN f.world_minute - 4320 AND f.world_minute - 60
                  AND (f.world_minute - NEW.minute) % 60 = 0
              ))
              OR s.source = 'RETURN' AND f.verb IN ('CONFIRM', 'IMPORT') AND NEW.minute >= 0
              AND length(trim(json_extract(f.state, '$.opportunity'))) BETWEEN 1 AND 160
              AND (f.verb = 'IMPORT' OR f.world_minute IS NULL OR NEW.minute = f.world_minute)
          )
          AND (SELECT state FROM campaign_object_versions p WHERE p.object_pk = f.place_object_pk
               AND (p.event_pk < f.event_pk OR (f.verb = 'IMPORT' OR s.source = 'BEFORE')
                    AND p.event_pk = f.event_pk AND p.ordinal < f.ordinal)
               ORDER BY p.version_pk DESC LIMIT 1) IS NOT NULL
          AND (SELECT state FROM campaign_object_versions r WHERE r.object_pk = witness.object_pk
               AND (r.event_pk < f.event_pk OR (f.verb = 'IMPORT' OR s.source = 'BEFORE')
                    AND r.event_pk = f.event_pk AND r.ordinal < f.ordinal)
               ORDER BY r.version_pk DESC LIMIT 1) IS NOT NULL
    ) THEN RAISE(ABORT, 'place report must match one confirmed image and its live same-game resident and place') END;
END;

CREATE TRIGGER project_campaign_place_report AFTER INSERT ON campaign_object_versions
WHEN EXISTS (SELECT 1 FROM campaign_place_report_image_facts WHERE version_pk = NEW.version_pk)
BEGIN
    SELECT CASE WHEN NEW.previous_version_pk IS NOT NULL
        THEN RAISE(ABORT, 'place report has exactly one immutable version') END;
    INSERT INTO campaign_place_reports(version_pk, place_object_pk, source_pk, minute)
    SELECT version_pk, place_object_pk, source_pk, json_extract(state, '$.minute')
    FROM campaign_place_report_image_facts WHERE version_pk = NEW.version_pk;
END;

CREATE TRIGGER immutable_campaign_place_reports_update BEFORE UPDATE ON campaign_place_reports
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_place_reports_delete BEFORE DELETE ON campaign_place_reports
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_place_report_sources_update BEFORE UPDATE ON campaign_place_report_sources
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_place_report_sources_delete BEFORE DELETE ON campaign_place_report_sources
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;
CREATE TRIGGER immutable_campaign_place_report_sources_insert BEFORE INSERT ON campaign_place_report_sources
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE VIEW campaign_place_report_trail AS
SELECT t.*, t.parent_key AS witness_key, o.parent_object_pk AS witness_object_pk,
    p.object_key AS place_key, r.place_object_pk, s.source, r.minute,
    json_extract(t.state, '$.account') AS account, json_extract(t.state, '$.opportunity') AS opportunity
FROM campaign_place_reports r JOIN campaign_object_trail t USING(version_pk)
JOIN campaign_objects o USING(object_pk)
JOIN campaign_objects p ON p.object_pk = r.place_object_pk
JOIN campaign_place_report_sources s USING(source_pk);
