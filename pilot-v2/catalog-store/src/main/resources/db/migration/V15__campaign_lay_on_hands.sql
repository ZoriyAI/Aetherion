INSERT INTO campaign_verbs(verb) VALUES ('LAY_ON_HANDS');

-- Store only the player's allocation. The server owns availability, hit points and actual cost.
CREATE TRIGGER campaign_hands_input BEFORE INSERT ON campaign_events
WHEN NEW.verb_pk = (SELECT verb_pk FROM campaign_verbs WHERE verb = 'LAY_ON_HANDS')
BEGIN
    SELECT CASE WHEN json_valid(NEW.input) IS NOT 1 THEN RAISE(ABORT, 'invalid hands request') END;
    SELECT CASE WHEN (
        json_type(NEW.input) = 'object'
        AND (SELECT count(*) FROM json_each(NEW.input)) = 3
        AND json_type(NEW.input, '$.target') = 'text'
        AND json_extract(NEW.input, '$.target') IN ('p1','p2','p3','p4','resident:opening','resident:second','resident:third')
        AND json_type(NEW.input, '$.points') = 'integer'
        AND json_extract(NEW.input, '$.points') >= 0
        AND json_type(NEW.input, '$.cleanse') IN ('true','false')
        AND json_extract(NEW.input, '$.points') + 5 * json_extract(NEW.input, '$.cleanse') BETWEEN 1 AND 100
    ) IS NOT 1 THEN RAISE(ABORT, 'invalid hands allocation') END;
END;
