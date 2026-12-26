# Legacy Save Families Inventory (`403a3be`) -> `CampaignSessionV1`

These five historical owners do not correspond one-to-one to engine versions. Verify format, schema and catalog pin separately. ADR-0031 keeps old formats separate. Migration is a design task requiring a new decision and a tested reader and rollback. Never merge by overwriting the original save.

| Legacy Owner | File | `engineVersion` | Current Scope |
|---|---|---|---|
| `ItemSession` | `server-app/.../ItemSession.kt` | `2.0-stage1` | Single item, `p1`/`p2` knowledge, version |
| `RouteTrial` | `server-app/.../RouteTrial.kt` | `passage-trial-1` | Grid passage, OA window, `ACCEPT`/`DECLINE` |
| `RestTrial` | `server-app/.../RestTrial.kt` | `short-rest-1` | Short Rest, Hit Dice spend, `revision`, `closed` |
| `Evening` | `server-app/.../Evening.kt` | `public-evening-1` | `Company`, `Setting`, `history` (`FOLLOW`/`DECLINE`) |
| `SituationTrial` | `server-app/.../SceneArchive.kt` | `situation-trial-1` / `situation-network-1` | `TrialRecord`, `ProcessRecord`, `events`, `ContactBook`, `deliveries` |

## dev.13 additional formats

TurnDispatcher owns `campaign-v1` (save schema 1). LongRestTrial owns `long-rest-1` separately. An inventory of old owners is not a migration. Keep source bytes intact, reject foreign pins and unknown versions, and preserve open decisions, per-seat knowledge, pending dice and operation receipts. Compare two independent reopenings before proposing a conversion.
