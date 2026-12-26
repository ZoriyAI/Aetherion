---
name: aetherion-dnd24-rules-core
description: Use when implementing, auditing, or fixing core D&D 2024 (SRD 5.2.1) tabletop rules in Aetherion Pilot 2.0, including d20 Tests, Advantage/Disadvantage, Action Economy, Short/Long Rest (T-05), Level-1 Character Sheet (T-06), Origin Feats, Background ASIs, and the 15 official conditions. Do NOT use for UI styling or non-rules DevOps tasks.
license: MIT
metadata:
  domain: dnd-2024-srd-5.2.1
  project: aetherion-pilot-2.0
  version: "1.0.1"
---

# Aetherion D&D 2024 Core Rules (SRD 5.2.1)

## Non-Negotiable Edition Guardrail
You are implementing **D&D 2024 (SRD 5.2.1, CC-BY-4.0)** — **never D&D 2014 (SRD 5.1)**. Before writing or modifying any rule in `core-rules`, check [`references/dnd24-vs-2014-deltas.md`](references/dnd24-vs-2014-deltas.md) so pretrained 2014 priors do not leak into code or tests.

## When to Use
- Implementing or modifying d20 Tests (Ability Checks, Saving Throws, Attack Rolls), Proficiency Bonus, Advantage/Disadvantage, Heroic Inspiration.
- Implementing `LongRest` (`T-05`), `ShortRest`, interrupted rest logic, or Hit Dice recovery.
- Building `CharacterSheetV1` (`T-06`): Species, Background (ability score increases + Origin Feat), Class L1, AC calculation, proficiencies, equipment, spell slots.
- Implementing or verifying any of the **15 SRD 5.2.1 conditions** (see [`references/conditions-15-srd521.md`](references/conditions-15-srd521.md)).

## Core Domain Ontology (How D&D 2024 Structures Rules)

1. **d20 Test Contract (Never Conflate the 3 Types)**
   - **Ability Check**: `d20 + abilityMod + proficiency(if proficient) + bonuses` vs DC. Natural 20/1 is **NOT** an automatic success/failure.
   - **Saving Throw**: `d20 + abilityMod + saveProficiency + bonuses` vs DC. Natural 20/1 is **NOT** an automatic success/failure (exception: **Death Saving Throw**, where Nat 1 = 2 failures, Nat 20 = regain 1 HP).
   - **Attack Roll**: `d20 + abilityMod + proficiency(if proficient) + bonuses` vs AC. Natural 1 always misses; Natural 20 always hits and is a **Critical Hit** (roll all damage dice twice, then add flat modifiers once).
   - **Advantage / Disadvantage**: Multiple sources never stack; any combination of ≥1 Advantage and ≥1 Disadvantage cancels to a normal roll.

2. **Action Economy (Turn Structure)**
   - On your turn: **1 Action**, **Movement** (up to Speed, splittable), up to **1 Bonus Action** (only if a feature grants one), and **1 free object interaction**.
   - After spending a Reaction, wait until the start of that creature’s next turn. Round boundaries alone never reset it. Apply explicit exceptions only.
   - Standard Actions in 2024: `Attack`, `Dash`, `Disengage`, `Dodge`, `Help`, `Hide`, `Influence`, `Magic`, `Ready`, `Search`, `Study`, `Utilize`.

3. **Rests (`T-05`, D&D 2024 Exact Rules)**
   - **Short Rest** (SRD 5.2.1, Rules Glossary) requires at least 1 HP at the start and 1 hour of light activity. Rolling Initiative, casting a non-cantrip or taking damage interrupts it without benefits. At completion spend Hit Point Dice one at a time, restoring max(1, roll + CON modifier) up to maximum HP. Decide after each roll. Refresh eligible features.
   - **Long Rest** starts at 1+ HP and at least 16 hours after finishing the previous Long Rest. Require 8+ hours, at least 6 hours of sleep and at most 2 hours of light activity. The three Short Rest interruptions also stop a Long Rest immediately. One hour of walking or physical exertion also stops it. After at least an hour of rest, an interruption grants Short Rest benefits. Immediate resumption adds one hour per interruption. Completion restores normal HP maximum, HP, spent Hit Point Dice, reduced ability scores and eligible features. Reduce Exhaustion by one level.

4. **Character Creation L1 (`T-06`, D&D 2024 Exact Rules)**
   - Ability score increases (`+2/+1` or `+1/+1/+1`) come from **Background**, NOT Species.
   - **Origin Feat** comes from Background (plus Human's Versatile trait).
   - Base AC without armor = `10 + DEX mod`; light/medium/heavy armor formulas must come from catalog armor rows (never hardcoded magic numbers).

## Verification Workflow
1. Read [`references/dnd24-vs-2014-deltas.md`](references/dnd24-vs-2014-deltas.md) and [`references/conditions-15-srd521.md`](references/conditions-15-srd521.md) before touching rule code.
2. Add boundary & negative-assertion unit tests (e.g., prove `LongRest` restores 100% of spent Hit Dice, prove `Stunned` allows movement, prove `Exhaustion` applies `-2 * level` to d20 Tests and `-5 * level` ft speed).
3. Run the full JVM + ArchUnit suite: `bash gradlew --no-daemon test check`.
4. Validate this skill pack after any doc edits:
   ```bash
   python3 .agents/skills/aetherion-dnd24-rules-core/scripts/validate_skill_pack.py .agents/skills
   ```
