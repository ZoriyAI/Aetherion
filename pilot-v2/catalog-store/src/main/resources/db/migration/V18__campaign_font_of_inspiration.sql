INSERT INTO campaign_verbs(verb) VALUES ('FONT_OF_INSPIRATION');

-- The player selects a slot circle. Kotlin validates availability and owns both resource changes.
CREATE TRIGGER campaign_font_of_inspiration_input BEFORE INSERT ON campaign_events
WHEN NEW.verb_pk = (SELECT verb_pk FROM campaign_verbs WHERE verb = 'FONT_OF_INSPIRATION')
BEGIN
    SELECT CASE WHEN instr(NEW.input, char(0)) > 0 OR json_valid(NEW.input) IS NOT 1
        THEN RAISE(ABORT, 'invalid font of inspiration request') END;
    SELECT CASE WHEN (
        json_type(NEW.input) = 'object'
        AND (SELECT count(*) FROM json_each(NEW.input)) = 1
        AND json_type(NEW.input, '$.circle') = 'integer'
        AND json_extract(NEW.input, '$.circle') BETWEEN 1 AND 9
    ) IS NOT 1 THEN RAISE(ABORT, 'invalid font of inspiration circle') END;
END;
