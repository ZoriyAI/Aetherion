-- No backfill: an earlier image without purchase is not evidence of payment.
CREATE VIEW campaign_purchase_image_facts AS
SELECT v.version_pk, v.object_pk, v.previous_version_pk, v.state,
    o.game_pk, o.basis_pk, o.parent_object_pk, o.first_event_pk, v.event_pk,
    CASE WHEN json_valid(v.state) THEN json_type(v.state, '$.purchase') END AS purchase_type,
    CASE WHEN json_valid(v.state) THEN json_type(v.state, '$.purchase.seller') END AS seller_type,
    CASE WHEN json_valid(v.state) THEN json_type(v.state, '$.purchase.priceCp') END AS price_type,
    CASE WHEN json_valid(v.state) THEN json_extract(v.state, '$.purchase.priceCp') END AS price_cp,
    CASE WHEN json_valid(v.state) THEN (
        SELECT count(*) FROM json_each(v.state, '$.purchase')
    ) END AS purchase_fields,
    CASE WHEN json_valid(v.state) THEN (
        SELECT count(*) FROM json_each(v.state) WHERE key = 'purchase'
    ) END AS purchase_occurrences,
    CASE WHEN json_valid(v.state) THEN (
        SELECT s.object_pk FROM campaign_objects s JOIN campaign_object_kinds sk USING(kind_pk)
        WHERE s.game_pk = o.game_pk AND sk.kind = 'RESIDENT'
          AND s.object_key = json_extract(v.state, '$.purchase.seller')
    ) END AS seller_object_pk,
    w.owner_object_pk AS buyer_object_pk, w.held
FROM campaign_object_versions v JOIN campaign_objects o USING(object_pk)
JOIN campaign_weapon_image_facts w USING(version_pk);

CREATE TABLE campaign_weapon_purchases (
    version_pk INTEGER PRIMARY KEY REFERENCES campaign_object_versions(version_pk),
    seller_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk),
    buyer_object_pk INTEGER NOT NULL REFERENCES campaign_objects(object_pk),
    price_cp INTEGER NOT NULL CHECK(price_cp > 0)
) STRICT;

CREATE TRIGGER campaign_purchase_matches_image BEFORE INSERT ON campaign_weapon_purchases
BEGIN
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM campaign_purchase_image_facts f
        JOIN campaign_events e ON e.event_pk = f.event_pk JOIN campaign_verbs verb USING(verb_pk)
        WHERE f.version_pk = NEW.version_pk AND f.previous_version_pk IS NULL
          AND f.event_pk = f.first_event_pk AND verb.verb = 'CONFIRM'
          AND f.purchase_type = 'object' AND f.purchase_fields = 2 AND f.purchase_occurrences = 1
          AND f.seller_type = 'text' AND f.seller_object_pk = NEW.seller_object_pk
          AND f.price_type = 'integer' AND typeof(f.price_cp) = 'integer' AND f.price_cp = NEW.price_cp
          AND f.buyer_object_pk = NEW.buyer_object_pk AND f.parent_object_pk = NEW.buyer_object_pk
          AND f.basis_pk IS NOT NULL AND f.held = 0
    ) THEN RAISE(ABORT, 'purchase must match initial confirmed image and same-game seller and buyer') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM campaign_weapon_purchases p
        JOIN campaign_object_versions v ON v.version_pk = p.version_pk
        JOIN campaign_objects sold ON sold.object_pk = v.object_pk
        JOIN campaign_purchase_image_facts f ON f.version_pk = NEW.version_pk
        WHERE sold.game_pk = f.game_pk AND sold.basis_pk = f.basis_pk
          AND p.seller_object_pk = NEW.seller_object_pk
    ) THEN RAISE(ABORT, 'seller already sold this weapon basis in this game') END;
END;

CREATE TRIGGER project_campaign_weapon_purchase AFTER INSERT ON campaign_object_versions
WHEN EXISTS (SELECT 1 FROM campaign_weapon_image_facts WHERE version_pk = NEW.version_pk)
BEGIN
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM campaign_purchase_image_facts f WHERE f.version_pk = NEW.version_pk
          AND f.purchase_type IS NOT NULL
          AND (f.purchase_type IS NOT 'object' OR f.purchase_fields IS NOT 2 OR f.purchase_occurrences IS NOT 1
            OR f.seller_type IS NOT 'text' OR f.seller_object_pk IS NULL OR f.price_type IS NOT 'integer'
            OR typeof(f.price_cp) IS NOT 'integer' OR f.price_cp <= 0)
    ) THEN RAISE(ABORT, 'invalid weapon purchase metadata') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM campaign_purchase_image_facts f
        JOIN campaign_purchase_image_facts first ON first.object_pk = f.object_pk AND first.previous_version_pk IS NULL
        WHERE f.version_pk = NEW.version_pk AND f.previous_version_pk IS NOT NULL AND f.state IS NOT NULL
          AND (f.purchase_type IS NOT first.purchase_type OR f.seller_object_pk IS NOT first.seller_object_pk
            OR f.price_cp IS NOT first.price_cp)
    ) THEN RAISE(ABORT, 'weapon purchase provenance is immutable') END;
    INSERT INTO campaign_weapon_purchases(version_pk, seller_object_pk, buyer_object_pk, price_cp)
    SELECT version_pk, seller_object_pk, buyer_object_pk, price_cp FROM campaign_purchase_image_facts
    WHERE version_pk = NEW.version_pk AND previous_version_pk IS NULL AND purchase_type IS NOT NULL;
END;

CREATE TRIGGER immutable_campaign_weapon_purchases_update BEFORE UPDATE ON campaign_weapon_purchases
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE TRIGGER immutable_campaign_weapon_purchases_delete BEFORE DELETE ON campaign_weapon_purchases
BEGIN SELECT RAISE(ABORT, 'immutable campaign history'); END;

CREATE VIEW campaign_purchase_trail AS
SELECT t.*, s.object_key AS seller_key, b.object_key AS buyer_key,
    p.seller_object_pk, p.buyer_object_pk, p.price_cp
FROM campaign_weapon_purchases p JOIN campaign_object_trail t USING(version_pk)
JOIN campaign_objects s ON s.object_pk = p.seller_object_pk
JOIN campaign_objects b ON b.object_pk = p.buyer_object_pk;
