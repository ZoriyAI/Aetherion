---
name: aetherion-dnd24-spells-catalog
description: Use when implementing executable spells (SpellsWave1, T-08), auditing SRD 5.2.1 spellcasting rules (1 spell slot per turn, concentration, ritual, upcasting), or modifying Aetherion's SQLite catalog (catalog-v2.sqlite) and reviewed-traits.json with CC-BY-4.0 compliance. Do NOT use for non-SRD lore writing.
license: MIT
metadata:
  domain: dnd-2024-spells-catalog
  project: aetherion-pilot-2.0
  version: "2.0.1"
---

# Aetherion D&D 2024 Spells & SRD 5.2.1 Catalog

## Critical Data Integrity Warning
- Verify external datasets against the official release. Do not import unverified summaries or model-generated rule text. The reviewed adkinn conditions.json had only 14 entries and omitted Exhaustion.
- The **only** authoritative source for Aetherion catalog data is the official **`SRD_CC_v5.2.1.pdf`** (CC-BY-4.0) and Aetherion's verified migration/verification scripts (`verification/spell-concentration.py`).

## When to Use
- Implementing executable spells (`T-08` / `SpellsWave1` and subsequent waves).
- Updating `catalog-v2.sqlite` (`794 accepted` records: 339 spells, 255 monsters, 38 weapons, 13 armor, 149 gear).
- Updating `reviewed-traits.json` for monster vulnerabilities, resistances, and immunities.
- Verifying CC-BY-4.0 attribution and license gates.

## Catalog Governance Rules

1. **Strict Row Classification (`accepted` vs `reference`, with conditional predicates handled separately)**
   - Only `accepted` SRD 5.2.1 records may enter executable gameplay tables.
   - Never silently promote `reference`-only rows (e.g., `Awakened Shrub`, `Salamander` when excluded by catalog policy) into `reviewed-traits.json`.
   - **Conditional vulnerabilities/traits** (e.g., `Rakshasa`: vulnerable to `Piercing` damage **only** from weapons wielded by creatures under the `Bless` spell per SRD 5.2.1 p. 317) must **never** be flattened into unconditional vulnerability flags — model the predicate explicitly or keep excluded until conditional predicates exist.

2. **Spellcasting Rules (D&D 2024 Exact Mechanics)**
   - Read [`references/spellcasting-2024-rules.md`](references/spellcasting-2024-rules.md) before coding any spell.
   - **One Spell with a Spell Slot per Turn**: A caster may expend a spell slot for at most **one** spell per turn (cantrips, racial/item/feat casts that do not expend a slot, and Reaction spells on *another* creature's turn do not violate this rule).
   - **Concentration**: Casting a new Concentration spell immediately drops the prior Concentration spell *before* the new spell resolves; verify against `verification/spell-concentration.py` (`339` headers, `133` concentration, `29` ritual).
   - Test a second slot expenditure on the same turn, then a legal cast on another turn. Utility, healing, control and ward effects use their own typed handlers. Never dereference `damage!!`. Test Light and Bless without a damage field. The ten entries are a target list and require individual execution evidence.
   - **Pre-Spend Validation**: Validate slot level, range, sight/LOS, components, and target eligibility *before* deducting the spell slot.

## Verification Workflow
1. Run `python3 -B verification/spell-concentration.py SRD_CC_v5.2.1.pdf` whenever touching spell metadata.
2. Run catalog migration, vulnerability (`Gemini03VulnerabilityCatalogTest`), and license gate tests via `bash gradlew --no-daemon test check`.
3. Never commit copyrighted WotC non-SRD 2024 book text into the repository.
