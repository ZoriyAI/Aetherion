# ADR-0081 browser growth verification

Run from the repository root with the same arguments and environment as `verify-endings.mjs`:

```bash
node ops/pilot-2.0/lan/verify-growth.mjs "$DISTRIBUTION" "$NEW_EVIDENCE_DIRECTORY" "$PRIVATE_NIC" "$SERVER_JAR_SHA256"
```

Use Node 24 and set `PLAYWRIGHT_MODULE`; optionally set `PLAYWRIGHT_EXECUTABLE_PATH` and `JAVA_HOME`. The distribution must contain the matching server JAR. The output directory must be new. The probe retains its samples, server log and failure evidence and selects its own isolated port, model provider and new campaign saves.

The fixture creates a fighter and wizard with different scores, skills and completed sheets. It commits one peaceful public `SPEAK`: `ACTIVITY` returns `NONE`, `GM` returns `SCENE`. This path does not request `CHECK`. `ADVANCEMENT` receives exactly one public `events` entry with id 1 and returns `{event:1}`. Private sheets must be absent from that context.

The probe uses `#growth-record[data-mode]`, `#growth-evidence`, `#growth-hero`, `#growth-result` and `[data-action=growth-review|growth-fixed|growth-roll]`.

The RU 390×844 case uses fighter FIXED and wizard ROLL; EN 412×915 reverses them. Every personal choice checks an exact successful retry, a fresh operation with a stale revision returning 409, and a fresh operation with the current revision in EARNED returning 400. Both rejection paths must preserve SQLite and model-call counts. Each choice is reloaded and survives a real isolated preview restart. The shared-phone curtain must remain opaque after reload. Revealing the wizard must show its own unchanged L1 sheet/runtime and a pending CHOOSE branch; returning to the fighter must preserve its own EARNED result.

The probe compares personal resources, slots, money, equipment and world time except the permitted HP, Hit Die and slot-maximum changes. It verifies wizard first-circle maximum slots 2→3 with used slots unchanged. The current wizard gameplay provides cantrips and no implemented first-circle spending path; an already-spent wizard slot requires separate server verification and is reported as `previouslySpentWizardSlot:false`.

Artifacts include per-stage PNG and projection/text/layout JSON, per-language results, `table.md`, `table.json`, `model-calls.json`, read-only SQLite integrity/FK/event/payload readback in `sqlite-final.json`, and aggregate `result.json`. Failure artifacts preserve the step, last view, provider/browser errors, screenshot, model calls and partial table.

A successful run proves the scripted real Chrome/LAN/packaged-JVM/SQLite workflow only. Live-model quality, physical-phone behavior and human acceptance require separate verification. Review the PNG, table, role budget and SQLite evidence together.
