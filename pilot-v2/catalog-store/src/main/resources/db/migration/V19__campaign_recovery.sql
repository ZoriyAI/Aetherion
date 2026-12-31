INSERT INTO campaign_verbs(verb) VALUES ('WAIT_FOR_RECOVERY');

-- Only the engine selects the deadline, recipients and resulting hit points.
CREATE TRIGGER campaign_recovery_input BEFORE INSERT ON campaign_events
WHEN NEW.verb_pk = (SELECT verb_pk FROM campaign_verbs WHERE verb = 'WAIT_FOR_RECOVERY')
BEGIN
    SELECT CASE WHEN instr(NEW.input, char(0)) > 0 OR json_valid(NEW.input) IS NOT 1
        THEN RAISE(ABORT, 'invalid recovery request') END;
    SELECT CASE WHEN json_type(NEW.input) IS NOT 'object' OR EXISTS (SELECT 1 FROM json_each(NEW.input))
        THEN RAISE(ABORT, 'recovery requires empty input') END;
END;
