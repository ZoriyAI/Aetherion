---
name: aetherion-gm-session-contract
description: Use when implementing or auditing Aetherion's CampaignSessionV1 (ADR-0031, T-01), WorldDraft confirm/edit/rollback (T-02), non-blocking NarrationKind.RULE clarify loop (T-03), mobile-shell web campaign flow (T-04), or AI-GM narration/state boundaries. Do NOT use for low-level math formulas.
license: MIT
metadata:
  domain: ai-gm-session-contract
  project: aetherion-pilot-2.0
  version: "2.0.1"
---

# Aetherion AI-GM & Campaign Session Contract

## Purpose
Unify Aetherion's working subsystems (`Evening`, `SituationTrial`, `CombatEngine`, `RestTrial`, `PassageEngine`, `SqliteCampaignStorageAdapter`) into a single playable browser campaign (`ADR-0031`) while keeping strict separation between deterministic engine state and AI-GM narration.

## When to Use
- Implementing `CampaignSessionV1` and its HTTP bridge (POST /api/campaign, no SSE dependency) (`T-01`, `ADR-0031`).
- Implementing `WorldDraft` creation, editing, confirmation, and rollback (`T-02`, `GEM-007`).
- Fixing `NarrationKind.RULE` so rule questions clarify without aborting the player's turn (`T-03`, `GEM-009`).
- Wiring `mobile-shell` for 1–4 player shared-phone / LAN play and Day-2 resume (`T-04`, `GEM-006`, `GEM2-010`).

## Non-Negotiable Session & AI-GM Invariants

1. **Single Authoritative State (`revision`) & `Persist-Before-Narrate`**
   - Every state mutation increments `revision` via TurnDispatcher and CampaignStoragePort on SQLite atomically **before** any narration response is emitted to clients.
   - Read [legacy save families](references/legacy-saves-consolidation.md). A stale expected revision or conflicting operation returns 409 without partial writes. The exact latest operation and digest may be replayed safely. Never reuse the saved roll for a different operation.
   - Never let the LLM hand-craft raw save JSON; all state mutations pass through typed Kotlin domain commands / factories.

2. **`DRAFT -> Canon` Gate (`T-02` / `WorldDraft`)**
   - The starting player supplies the premise for any party of 1–4. Only the AI Architect develops the world. Only the AI GM runs it. Hooks are optional. A service outage pauses the request without a scripted substitute or human referee.
   - Players can inspect, edit, or reject (`rollback`) the draft; nothing enters persisted canon until explicit confirmation.

3. **Non-Blocking `NarrationKind.RULE` Clarify Loop (`T-03`)**
   - Distinguish **information/rule questions** (*"How much is the ferry?"*, *"Can I grapple him?"*) from **committed actions**.
   - An information request can be answered directly. For a mechanical request, `NarrationKind.RULE` can lead to a pending check, clarification or cancellation **without** ending the turn or spending actions/resources.

4. **Prompt-Injection Quarantine & Two-View Visibility**
   - Wrap untrusted player text in a typed boundary (`PlayerText` pattern) before inserting into AI-GM prompts.
   - Strictly separate **Player-Visible State** (scene, public HP/conditions, party journal) from **GM-Only State** (hidden traps, NPC secrets, unrevealed triggers) so client payloads never leak spoilers.

5. **Tabletop Pacing & Player Agency**
   - Read [`references/ai-gm-boundaries-and-draft-gate.md`](references/ai-gm-boundaries-and-draft-gate.md) for the live-table pacing checklist (silent-player nudge, no railroading when players refuse a hook, witness-scoped memory).

## Verification Workflow
1. Test full end-to-end Day-1 -> Save -> Reload -> Day-2 continuity under `SqliteCampaignStorageAdapter`.
2. Run JVM, `client-i18n`, `mobile-shell`, LAN, and both `verification/check-distribution.sh` modes (`default` and `PILOT_PYTHON_UNZIP=1`).

## Three bounded roles

The architect proposes a draft. Intent interpretation can only propose what the active player meant. The narrator gives voice to the world and NPCs. See [role and rejection boundaries](references/ai-gm-boundaries-and-draft-gate.md). These are three responsibilities, not a requirement for three models. Reproduce errors through the actual entry point before asserting an IntentReview rejection. Always test that malformed proposals cannot change the save.
