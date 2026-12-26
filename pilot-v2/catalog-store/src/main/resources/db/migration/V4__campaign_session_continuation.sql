INSERT INTO campaign_verbs(verb) VALUES ('CONTINUE');

CREATE TRIGGER campaign_session_origin BEFORE INSERT ON campaign_sessions
BEGIN
    SELECT CASE WHEN NEW.start_revision IS NOT (
        SELECT max(revision) FROM campaign_events WHERE game_pk = NEW.game_pk
    ) OR NOT EXISTS (
        SELECT 1 FROM campaign_events e
        JOIN campaign_identity g USING(game_pk)
        JOIN campaign_verbs v USING(verb_pk)
        WHERE e.game_pk = NEW.game_pk AND e.revision = NEW.start_revision
          AND (e.revision = g.initial_revision OR v.verb = 'CONTINUE')
    ) THEN RAISE(ABORT, 'session must start at initial or continued latest event') END;
END;

CREATE TRIGGER assign_continued_campaign_session AFTER INSERT ON campaign_events
WHEN (SELECT verb FROM campaign_verbs WHERE verb_pk = NEW.verb_pk) = 'CONTINUE'
BEGIN
    INSERT INTO campaign_sessions(game_pk, start_revision) VALUES (NEW.game_pk, NEW.revision);
END;
