---
name: aetherion-dnd24-combat-mastery
description: Use when implementing, modifying, or testing Aetherion's deterministic D&D 2024 combat engine, Initiative/Surprise, Attack/Damage/Save pipeline, the 8 Weapon Masteries (proposed ADR-0030, T-07), Concentration checks, Grapple cleanup, Legendary Resistance, or mutation tests. Do NOT use for lore narration or UI layout.
license: MIT
metadata:
  domain: dnd-2024-combat
  project: aetherion-pilot-2.0
  version: "2.0.1"
---

# Aetherion D&D 2024 Combat Engine & Weapon Mastery

## Architectural Mandate
The Kotlin engine (`core-rules`) **owns 100% of combat math, dice rolling, turn order, HP, conditions, and state mutations**. The LLM only narrates structured readbacks. Never allow an LLM prompt or adapter to compute AC, damage, save DCs, or condition expiry.

## When to Use
- Implementing `WeaponMasteryEngine` (`T-07`, `proposed ADR-0030`) across combat phases.
- Modifying `CombatEngine`, `CombatChecks`, initiative order, opportunity attacks, or damage resistance/vulnerability/immunity resolution.
- Auditing Concentration, Legendary Resistance, Grapple release invariants, or writing mutation tests (`M01..M04` pattern).

## Combat Execution Pipeline (Pre-Spend Validation -> Atomic Resolve -> Readback)

1. **Pre-Spend Validation (Before Mutating State)**
   - Verify actor turn/reaction eligibility, actor is not `INCAPACITATED` (for actions/bonus/reactions), target is valid/alive, range/reach is legal, and required resource (action/slot/ammo) is available.
   - If invalid, return a typed rejection **without spending** the action or mutating `campaignVersion`.

   - For an Opportunity Attack check sight, actual reach, reaction availability and Disengage. Pause before crossing. Teleport and displacement without the target spending movement, an action, a Bonus Action or a Reaction do not provoke. Compulsion alone does not settle this question. Save remaining movement and resume after the decision.

2. **Initiative & Round Start (2024 Rules)**
   - Apply **Advantage** if `INVISIBLE`, **Disadvantage** if `INCAPACITATED` or `SURPRISED`.
   - Expire start-of-turn / end-of-turn timed effects deterministically (e.g., `Slow` ends at start of attacker's next turn; `Vex` expires at end of attacker's next turn).

3. Verify mastery access for this weapon kind separately from weapon proficiency. Reject a second Nick extra attack in the same turn or a Push against a Huge or Gargantuan creature. Keep the legal attack and its damage distinct from an ineligible rider. Test each rejection with resource and position assertions.

   **Phased Weapon Mastery Execution (`proposed ADR-0030` — Never Monolithic `applyOnHit`)**
   - Load [`references/weapon-masteries-8.md`](references/weapon-masteries-8.md) before coding any mastery.
   - Masteries fire in **distinct combat phases**:
     - **Action Economy Hook**: `NICK` (moves Light weapon extra attack into Attack action, 1/turn, no double grant).
     - **On-Miss Hook**: `GRAZE` (deals ability modifier damage of weapon's damage type on miss).
     - **On-Hit (Pre/Post Damage) Hooks**: `PUSH`, `SAP`, `TOPPLE` (triggers CON save; allows Legendary Resistance!), `CLEAVE` (1/turn extra melee attack against 2nd target within 5 ft of first, no positive ability mod on damage).
     - **On-Hit-With-Damage (>0) Hooks**: `SLOW` (`-10` ft speed, non-stacking), `VEX` (Advantage on next attack vs same target before end of next turn).

4. **Mandatory Post-Effect Invariants**
   - Check [`references/combat-invariants-checklist.md`](references/combat-invariants-checklist.md) for every regression invariant discovered in Aetherion audits:
     - `GEM3-001`: `useLegendaryResistance` must be scoped strictly to the **immediately pending failed save**, cleared on any intervening action (`MoveActor`, `Heal`, `DealDamage`).
     - `GEM3-002`: Guard `CombatChecks.contested` against `Int.MAX_VALUE` overflow; always call `releaseBrokenGrapples()` after `Effect.World` or forced movement (`PUSH`).
     - Concentration save DC = `min(30, max(10, floor(damageTaken / 2)))` per damage instance; also breaks immediately on `INCAPACITATED` or death.

## Verification Workflow
1. Inject deterministic `DicePort` in all combat tests (zero nondeterministic flakes).
2. Add at least 1 **red-before-fix** regression test and 1 **mutation check** (verify a targeted defect in the new rule causes `gradlew test` to exit non-zero).
3. Run `bash gradlew --no-daemon test check` and confirm ArchUnit layer boundaries remain green.
