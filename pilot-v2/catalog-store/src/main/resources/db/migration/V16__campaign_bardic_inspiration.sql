INSERT INTO campaign_verbs(verb) VALUES ('BARDIC_INSPIRATION'), ('BARDIC_DECISION');

-- The player confirms range and perception. The server owns the die, expiry and resource cost.
CREATE TRIGGER campaign_bardic_grant_input BEFORE INSERT ON campaign_events
WHEN NEW.verb_pk = (SELECT verb_pk FROM campaign_verbs WHERE verb = 'BARDIC_INSPIRATION')
BEGIN
    SELECT CASE WHEN json_valid(NEW.input) IS NOT 1 THEN RAISE(ABORT, 'invalid bardic request') END;
    SELECT CASE WHEN (
        json_type(NEW.input) = 'object'
        AND (SELECT count(*) FROM json_each(NEW.input)) = 2
        AND json_type(NEW.input, '$.target') = 'text'
        AND json_extract(NEW.input, '$.target') IN ('p1','p2','p3','p4')
        AND json_type(NEW.input, '$.perceivableAndWithin60Feet') = 'true'
    ) IS NOT 1 THEN RAISE(ABORT, 'invalid bardic grant') END;
END;

CREATE TRIGGER campaign_bardic_decision_input BEFORE INSERT ON campaign_events
WHEN NEW.verb_pk = (SELECT verb_pk FROM campaign_verbs WHERE verb = 'BARDIC_DECISION')
BEGIN
    SELECT CASE WHEN json_valid(NEW.input) IS NOT 1 THEN RAISE(ABORT, 'invalid bardic request') END;
    SELECT CASE WHEN (
        json_type(NEW.input) = 'object'
        AND (SELECT count(*) FROM json_each(NEW.input)) = 1
        AND json_type(NEW.input, '$.use') IN ('true','false')
    ) IS NOT 1 THEN RAISE(ABORT, 'invalid bardic decision') END;
END;
