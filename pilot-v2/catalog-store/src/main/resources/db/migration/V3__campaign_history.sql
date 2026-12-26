CREATE TABLE campaign_verbs (verb_pk INTEGER PRIMARY KEY, verb TEXT NOT NULL UNIQUE) STRICT;
CREATE TABLE campaign_object_kinds (kind_pk INTEGER PRIMARY KEY, kind TEXT NOT NULL UNIQUE) STRICT;
CREATE TABLE campaign_seats (seat_pk INTEGER PRIMARY KEY, seat TEXT NOT NULL UNIQUE) STRICT;
CREATE TABLE campaign_object_bases (
    basis_pk INTEGER PRIMARY KEY,
    basis TEXT NOT NULL UNIQUE CHECK(length(trim(basis)) > 0)
) STRICT;
INSERT INTO campaign_verbs(verb) VALUES ('CREATE'), ('EDIT'), ('UNDO'), ('REJECT'), ('ACCEPT'), ('SPEAK'), ('PASS'),
    ('REVEAL'), ('CANCEL'), ('SHEET'), ('ROLL'), ('CONFIRM'), ('REST_SPEND'), ('REST_FINISH'), ('NPC_STEP'), ('BATTLE'), ('REACT'), ('IMPORT');
INSERT INTO campaign_object_kinds(kind) VALUES ('WORLD'), ('PREMISE'), ('DRAFT'), ('HERO'), ('RESIDENT'), ('WEAPON'), ('ARMOR'),
    ('SHIELD'), ('HOOK'), ('PLACE'), ('CLOCK'), ('ENCOUNTER'), ('THREAD'), ('SPELL'), ('SESSION');
INSERT INTO campaign_seats(seat) VALUES ('p1'), ('p2'), ('p3'), ('p4');

CREATE TABLE campaign_identity (
    game_pk INTEGER PRIMARY KEY,
    campaign_id TEXT NOT NULL UNIQUE REFERENCES campaign_saves(campaign_id),
    game_id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16))))
        CHECK(length(game_id) = 32 AND game_id NOT GLOB '*[^0-9a-f]*'),
    initial_revision INTEGER NOT NULL CHECK(initial_revision >= 0),
    FOREIGN KEY(game_pk, initial_revision) REFERENCES campaign_events(game_pk, revision)
        DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE TABLE campaign_events (
    event_pk INTEGER PRIMARY KEY,
    game_pk INTEGER NOT NULL REFERENCES campaign_identity(game_pk),
    revision INTEGER NOT NULL CHECK(revision >= 0),
    operation TEXT NOT NULL CHECK(length(trim(operation)) > 0),
    seat_pk INTEGER NOT NULL REFERENCES campaign_seats(seat_pk),
    verb_pk INTEGER NOT NULL REFERENCES campaign_verbs(verb_pk),
    input TEXT NOT NULL,
    delta TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE(game_pk, revision),
    UNIQUE(game_pk, operation),
    UNIQUE(game_pk, event_pk)
) STRICT;
CREATE TRIGGER campaign_event_order BEFORE INSERT ON campaign_events
BEGIN
    SELECT CASE WHEN NEW.revision IS NOT (
        SELECT s.state_version FROM campaign_saves s JOIN campaign_identity g USING(campaign_id) WHERE g.game_pk = NEW.game_pk
    ) THEN RAISE(ABORT, 'history must match saved revision') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_events WHERE game_pk = NEW.game_pk
    ) AND NOT (
        (SELECT verb FROM campaign_verbs WHERE verb_pk = NEW.verb_pk) = 'IMPORT' OR
        (SELECT verb FROM campaign_verbs WHERE verb_pk = NEW.verb_pk) = 'CREATE' AND NEW.revision = 1
    ) THEN RAISE(ABORT, 'history must start with CREATE or IMPORT') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM campaign_events WHERE game_pk = NEW.game_pk
    ) AND ((SELECT verb FROM campaign_verbs WHERE verb_pk = NEW.verb_pk) IN ('CREATE', 'IMPORT') OR NEW.revision IS NOT (
        SELECT max(revision) + 1 FROM campaign_events WHERE game_pk = NEW.game_pk
    )) THEN RAISE(ABORT, 'history revision must advance by one') END;
END;

CREATE TABLE campaign_sessions (
    session_pk INTEGER PRIMARY KEY,
    game_pk INTEGER NOT NULL REFERENCES campaign_identity(game_pk),
    session_id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16))))
        CHECK(length(session_id) = 32 AND session_id NOT GLOB '*[^0-9a-f]*'),
    start_revision INTEGER NOT NULL,
    UNIQUE(game_pk, start_revision),
    UNIQUE(game_pk, session_pk),
    FOREIGN KEY(game_pk, start_revision) REFERENCES campaign_events(game_pk, revision)
) STRICT;
CREATE TRIGGER assign_initial_campaign_session AFTER INSERT ON campaign_events
WHEN NEW.revision = (SELECT initial_revision FROM campaign_identity WHERE game_pk = NEW.game_pk)
BEGIN
    INSERT INTO campaign_sessions(game_pk, start_revision) VALUES (NEW.game_pk, NEW.revision);
END;

CREATE TABLE campaign_objects (
    object_pk INTEGER PRIMARY KEY,
    game_pk INTEGER NOT NULL REFERENCES campaign_identity(game_pk),
    object_key TEXT NOT NULL CHECK(length(trim(object_key)) > 0),
    kind_pk INTEGER NOT NULL REFERENCES campaign_object_kinds(kind_pk),
    basis_pk INTEGER REFERENCES campaign_object_bases(basis_pk),
    parent_object_pk INTEGER,
    first_event_pk INTEGER NOT NULL,
    UNIQUE(game_pk, object_key),
    UNIQUE(game_pk, object_pk),
    CHECK(parent_object_pk IS NULL OR parent_object_pk <> object_pk),
    FOREIGN KEY(game_pk, parent_object_pk) REFERENCES campaign_objects(game_pk, object_pk),
    FOREIGN KEY(game_pk, first_event_pk) REFERENCES campaign_events(game_pk, event_pk),
    FOREIGN KEY(object_pk, first_event_pk) REFERENCES campaign_object_versions(object_pk, event_pk)
        DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE TRIGGER campaign_object_origin BEFORE INSERT ON campaign_objects
BEGIN
    SELECT CASE WHEN NEW.first_event_pk IS NOT (
        SELECT event_pk FROM campaign_events WHERE game_pk = NEW.game_pk ORDER BY revision DESC LIMIT 1
    ) THEN RAISE(ABORT, 'object origin must belong to latest event') END;
END;
CREATE TABLE campaign_object_versions (
    version_pk INTEGER PRIMARY KEY,
    object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk),
    event_pk INTEGER NOT NULL REFERENCES campaign_events(event_pk),
    previous_version_pk INTEGER,
    ordinal INTEGER NOT NULL CHECK(ordinal >= 0),
    state TEXT,
    UNIQUE(object_pk, event_pk),
    UNIQUE(event_pk, ordinal),
    UNIQUE(object_pk, version_pk),
    FOREIGN KEY(object_pk, previous_version_pk) REFERENCES campaign_object_versions(object_pk, version_pk)
) STRICT;
CREATE INDEX campaign_object_versions_by_object ON campaign_object_versions(object_pk, version_pk);
CREATE INDEX campaign_objects_by_parent ON campaign_objects(game_pk, parent_object_pk);
CREATE TRIGGER campaign_object_version_order BEFORE INSERT ON campaign_object_versions
BEGIN
    SELECT CASE WHEN (SELECT game_pk FROM campaign_events WHERE event_pk = NEW.event_pk) IS NOT (
        SELECT game_pk FROM campaign_objects WHERE object_pk = NEW.object_pk
    ) THEN RAISE(ABORT, 'cross-game object event') END;
    SELECT CASE WHEN NEW.event_pk IS NOT (
        SELECT e.event_pk FROM campaign_events e JOIN campaign_objects o USING(game_pk)
        WHERE o.object_pk = NEW.object_pk ORDER BY e.revision DESC LIMIT 1
    ) THEN RAISE(ABORT, 'object version must belong to latest event') END;
    SELECT CASE WHEN NEW.previous_version_pk IS NOT (
        SELECT version_pk FROM campaign_object_versions WHERE object_pk = NEW.object_pk ORDER BY version_pk DESC LIMIT 1
    ) THEN RAISE(ABORT, 'object predecessor must be latest version') END;
    SELECT CASE WHEN NEW.previous_version_pk IS NULL AND (NEW.state IS NULL OR NEW.event_pk IS NOT (
        SELECT first_event_pk FROM campaign_objects WHERE object_pk = NEW.object_pk
    )) THEN RAISE(ABORT, 'object needs its initial image') END;
END;

CREATE VIEW campaign_event_trail AS
SELECT g.game_pk, g.game_id, s.session_pk, s.session_id, e.event_pk, g.campaign_id, e.revision,
    e.operation, p.seat, v.verb, e.input, e.delta, e.created_at,
    CASE WHEN json_valid(e.delta) THEN json_extract(e.delta, '$.worldMinute') END AS world_minute
FROM campaign_events e JOIN campaign_identity g USING(game_pk)
JOIN campaign_verbs v USING(verb_pk) JOIN campaign_seats p USING(seat_pk)
JOIN campaign_sessions s ON s.game_pk = e.game_pk AND s.start_revision = (
    SELECT max(start_revision) FROM campaign_sessions WHERE game_pk = e.game_pk AND start_revision <= e.revision
);
CREATE VIEW campaign_object_trail AS
SELECT e.game_pk, e.game_id, e.session_pk, e.session_id, e.campaign_id, o.object_pk, o.object_key,
    k.kind, b.basis, p.object_key AS parent_key, first.revision AS first_revision,
    e.event_pk, e.revision, e.created_at, prev_event.revision AS previous_revision, v.version_pk, v.previous_version_pk, v.ordinal, v.state
FROM campaign_object_versions v
JOIN campaign_objects o USING(object_pk)
JOIN campaign_object_kinds k USING(kind_pk)
LEFT JOIN campaign_object_bases b USING(basis_pk)
LEFT JOIN campaign_objects p ON p.object_pk = o.parent_object_pk
JOIN campaign_event_trail e ON e.event_pk = v.event_pk
JOIN campaign_events first ON first.event_pk = o.first_event_pk
LEFT JOIN campaign_object_versions prev ON prev.version_pk = v.previous_version_pk
LEFT JOIN campaign_events prev_event ON prev_event.event_pk = prev.event_pk;

CREATE TRIGGER immutable_campaign_events_update BEFORE UPDATE ON campaign_events
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_events_delete BEFORE DELETE ON campaign_events
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_objects_update BEFORE UPDATE ON campaign_objects
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_objects_delete BEFORE DELETE ON campaign_objects
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_object_versions_update BEFORE UPDATE ON campaign_object_versions
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_object_versions_delete BEFORE DELETE ON campaign_object_versions
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_identity_update BEFORE UPDATE ON campaign_identity
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_identity_delete BEFORE DELETE ON campaign_identity
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_sessions_update BEFORE UPDATE ON campaign_sessions
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_sessions_delete BEFORE DELETE ON campaign_sessions
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_verbs_update BEFORE UPDATE ON campaign_verbs
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_verbs_delete BEFORE DELETE ON campaign_verbs
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_object_kinds_update BEFORE UPDATE ON campaign_object_kinds
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_object_kinds_delete BEFORE DELETE ON campaign_object_kinds
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_seats_update BEFORE UPDATE ON campaign_seats
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_seats_delete BEFORE DELETE ON campaign_seats
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_object_bases_update BEFORE UPDATE ON campaign_object_bases
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_object_bases_delete BEFORE DELETE ON campaign_object_bases
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE INDEX campaign_object_versions_by_predecessor ON campaign_object_versions(object_pk, previous_version_pk);

CREATE VIEW campaign_object_lifetimes AS
SELECT g.game_pk, g.game_id, g.campaign_id, o.object_pk, o.object_key, k.kind, b.basis,
    p.object_key AS parent_key, first.revision AS first_revision, latest.revision AS latest_revision,
    CASE WHEN first.verb = 'IMPORT' THEN NULL ELSE first.created_at END AS created_at,
    first.created_at AS observed_at, latest.created_at AS updated_at
FROM campaign_objects o JOIN campaign_identity g USING(game_pk)
JOIN campaign_object_kinds k USING(kind_pk) LEFT JOIN campaign_object_bases b USING(basis_pk)
LEFT JOIN campaign_objects p ON p.object_pk = o.parent_object_pk
JOIN campaign_event_trail first ON first.event_pk = o.first_event_pk
JOIN campaign_event_trail latest ON latest.event_pk = (
    SELECT v.event_pk FROM campaign_object_versions v WHERE v.object_pk = o.object_pk ORDER BY v.version_pk DESC LIMIT 1
);
CREATE VIEW campaign_game_lifetimes AS
SELECT g.game_pk, g.game_id, g.campaign_id, first.revision AS first_revision, latest.revision AS latest_revision,
    CASE WHEN first.verb = 'IMPORT' THEN NULL ELSE first.created_at END AS created_at,
    first.created_at AS observed_at, latest.created_at AS updated_at
FROM campaign_identity g
JOIN campaign_event_trail first ON first.game_pk = g.game_pk AND first.revision = g.initial_revision
JOIN campaign_event_trail latest ON latest.game_pk = g.game_pk AND latest.revision = (
    SELECT max(revision) FROM campaign_events WHERE game_pk = g.game_pk
);
CREATE VIEW campaign_session_lifetimes AS
SELECT g.game_pk, g.game_id, g.campaign_id, s.session_pk, s.session_id,
    first.revision AS first_revision, latest.revision AS latest_revision,
    CASE WHEN first.verb = 'IMPORT' THEN NULL ELSE first.created_at END AS created_at,
    first.created_at AS observed_at, latest.created_at AS updated_at
FROM campaign_sessions s JOIN campaign_identity g USING(game_pk)
JOIN campaign_event_trail first ON first.game_pk = s.game_pk AND first.revision = s.start_revision
JOIN campaign_event_trail latest ON latest.session_pk = s.session_pk AND latest.revision = (
    SELECT max(e.revision) FROM campaign_event_trail e WHERE e.session_pk = s.session_pk
);
