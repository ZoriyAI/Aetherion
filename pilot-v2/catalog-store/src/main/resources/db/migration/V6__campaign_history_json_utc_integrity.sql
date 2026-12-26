-- Check only new rows. Preserve legacy opaque payloads, numeric CLOCK images and observation dates.
CREATE TRIGGER validate_campaign_events_json_utc BEFORE INSERT ON campaign_events
BEGIN
    SELECT CASE
        WHEN instr(NEW.input, char(0)) > 0 OR json_valid(NEW.input) IS NOT 1 THEN RAISE(ABORT, 'event input must be a JSON object')
        WHEN json_type(NEW.input) <> 'object' THEN RAISE(ABORT, 'event input must be a JSON object')
        WHEN instr(NEW.delta, char(0)) > 0 OR json_valid(NEW.delta) IS NOT 1 THEN RAISE(ABORT, 'event delta must be a JSON object')
        WHEN json_type(NEW.delta) <> 'object' THEN RAISE(ABORT, 'event delta must be a JSON object')
    END;
    SELECT CASE WHEN instr(NEW.created_at, char(0)) > 0 OR
        substr(NEW.created_at, 1, 19) NOT GLOB
            '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]'
        OR NOT (substr(NEW.created_at, 20) = 'Z' OR (
            length(NEW.created_at) >= 22 AND substr(NEW.created_at, 20, 1) = '.'
            AND substr(NEW.created_at, -1) = 'Z'
            AND substr(NEW.created_at, 21, length(NEW.created_at) - 21) NOT GLOB '*[^0-9]*'
        ))
        OR date(substr(NEW.created_at, 1, 10), '+0 days') IS NOT substr(NEW.created_at, 1, 10)
        OR CAST(substr(NEW.created_at, 12, 2) AS INTEGER) > 23
        OR CAST(substr(NEW.created_at, 15, 2) AS INTEGER) > 59
        OR CAST(substr(NEW.created_at, 18, 2) AS INTEGER) > 59
        THEN RAISE(ABORT, 'event created_at must be a valid UTC timestamp') END;
END;

CREATE TRIGGER validate_campaign_object_versions_json BEFORE INSERT ON campaign_object_versions
WHEN NEW.state IS NOT NULL
BEGIN
    SELECT CASE
        WHEN instr(NEW.state, char(0)) > 0 OR json_valid(NEW.state) IS NOT 1 THEN RAISE(ABORT, 'object version state must be a JSON object')
        WHEN json_type(NEW.state) <> 'object' THEN RAISE(ABORT, 'object version state must be a JSON object')
    END;
END;

-- A receipt is an accepted command, never a claim that every model attempt succeeded.
CREATE VIEW campaign_architect_commits AS
SELECT game_id, session_id, operation, revision, verb, created_at, 'COMMITTED' AS status
FROM campaign_event_trail
WHERE verb IN ('CREATE', 'EDIT');
