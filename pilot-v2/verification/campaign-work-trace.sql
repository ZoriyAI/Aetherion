-- Private history audit for one game. Bind :game to the stable game_id.
-- Both public trails expand the order, hire, object and event history. Resolve results
-- for this game first, otherwise SQLite can flatten the two into a >64-table join.
WITH outcomes AS MATERIALIZED (
    SELECT game_pk, work_object_pk, revision, minute, status
    FROM campaign_work_result_trail
    WHERE game_id = :game
)
SELECT o.object_key, o.hire_key, o.client_key, o.recipient_key, o.place_key,
       o.revision AS ordered_at_revision, o.minute AS started_at,
       o.minute + o.minutes AS due_at, r.revision AS resolved_at_revision,
       r.minute AS resolved_at, coalesce(r.status, 'RUNNING') AS status
FROM campaign_work_order_trail o
LEFT JOIN outcomes r ON r.game_pk = o.game_pk AND r.work_object_pk = o.object_pk
WHERE o.game_id = :game
ORDER BY o.revision, o.ordinal;
