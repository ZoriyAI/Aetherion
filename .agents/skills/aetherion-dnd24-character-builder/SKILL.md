---
name: aetherion-dnd24-character-builder
description: Use when implementing or validating Level-1 hero creation (CharacterSheet, T-06, GEM2-008), ActorState, 12 SRD 5.2.1 classes (L1-L20), Species, Background ASIs, Origin Feats, armor AC formulas (13 armor rows), proficiencies, starting equipment, or level-up progression in Aetherion Pilot 2.0. Do NOT use for combat round execution or AI-GM narration.
license: MIT
metadata:
  domain: dnd-2024-character-builder
  project: aetherion-pilot-2.0
  version: "2.0.1"
---

# Aetherion D&D 2024 Character Builder (`CharacterSheetV1` / `T-06`)

## Goal
Extend the verified dev.13 path through CharacterSheetInput.kt, CharacterSheet.kt, CharacterSheetClassRules.kt and HeroArmorRules.kt. CampaignSessionV1 stores the sheet for the active seat. The limited sheet accepts final scores. A full origin, species, equipment and advancement builder is a target, not a property of the current command.

## When to Use
- Extending T-06 beyond the current calculation sheet. Use CharacterSheetInputTest, CharacterSheetTest, CharacterSheetCheckTest and HeroArmorTest as starting points.
- Wiring 12 SRD 5.2.1 classes, Hit Dice, Save Proficiencies, Weapon Mastery counts, and L1 spell slots.
- Implementing the 13 catalog armor AC formulas, shields (`+2 AC`), and Unarmored Defense (Barbarian `10 + DEX + CON`, Monk `10 + DEX + WIS`).
- Preventing silent partial hero creation (`GEM2-008`).

## Non-Negotiable Creation Invariants (D&D 2024)

1. **Strict Reject on Incomplete Heroes (`failure_guard`)**
   - Reject creation if any required field is missing or invalid: `class`, `species`, `background`, `originFeat`, 6 ability scores (with legal 2024 Background ASI `+2/+1` or `+1/+1/+1`, max 20 at L1), required class/background proficiencies, or starting equipment.
   - Never silently default unknown species/background to empty bonuses (lesson from `neuralinitiative/character.py`).

2. **2024 Ability Scores, Species & Origin Feats**
   - Ability Score Increases come strictly from **Background** (never Species).
   - **Origin Feat** comes from Background (plus Human's Versatile trait).
   - Consult [`references/classes-12-l1-matrix.md`](references/classes-12-l1-matrix.md) for exact Hit Die, Saving Throw Proficiencies, and L1 features of all 12 SRD 5.2.1 classes.

3. **Catalog-Driven AC, HP & Proficiencies**
   - Read [`references/armor-ac-and-creation-2024.md`](references/armor-ac-and-creation-2024.md) before coding AC or HP formulas.
   - L1 Max HP = `max(hitDie) + CON mod` (minimum 1 HP).
   - Proficiency Bonus at L1–L4 = `+2` (L5–8: `+3`, L9–12: `+4`, L13–16: `+5`, L17–20: `+6`).
   - Armor AC must be computed from the 13 `accepted` armor rows in `catalog-v2.sqlite` (12 suits and one shield). Match HeroArmor.kt against the catalog. Apply each row’s attributes individually. A suit’s Stealth penalty and Strength threshold are independent.

4. **Round-Trip Persistence (`campaign-v1 JSON`)**
   - A created L1 hero must save inside `CampaignSessionV1` and reopen identically on Day 2 with zero loss of proficiencies, Origin Feat, AC, HP, Hit Dice, or spell slots.

## Verification Workflow

The following are target acceptance cases. Check existing tests first and never claim a proposed test is present.
1. Write `Level1HeroCreationTest` covering valid creation + round-trip reload across at least martial (`Fighter`) and caster (`Cleric` / `Wizard`) archetypes.
2. Add negative test proving **silent partial hero creation is rejected** (missing proficiencies, invalid Background ASI, or unknown Species).
3. Run `bash gradlew --no-daemon test check`.
