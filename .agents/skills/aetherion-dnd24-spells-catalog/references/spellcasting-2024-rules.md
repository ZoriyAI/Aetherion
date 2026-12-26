# D&D 2024 Spellcasting Rules & `SpellsWave1` (`T-08`)

## Core 2024 Spellcasting Invariants
1. **One Spell Slot per Turn**: On a turn, you can expend only one spell slot to cast a spell. (Replaces the 2014 Bonus Action spell rule.)
2. **Ritual Casting**: Adds 10 minutes to casting time, expends **no** spell slot, requires the spell to have the `Ritual` tag (29 spells in SRD 5.2.1) and the caster to have it prepared.
3. **Concentration** (133 spells in SRD 5.2.1):
   - Only 1 Concentration spell active per caster at a time.
   - Broken by: starting to cast a spell or activating another effect requiring Concentration, failing a CON save (`DC = min(30, max(10, floor(damage / 2)))`) when taking damage, becoming `INCAPACITATED`, or dying.
4. **Upcasting**: When cast with a higher-level slot, apply the spell's exact `Using a Higher-Level Spell Slot` scaling from SRD 5.2.1 (never guess dice scaling).

## `SpellsWave1` Priority Scope (`T-08`, 10 First-Evening Spells)

| Spell | Level | Conc / Ritual | Core Engine Requirement |
|---|---|---|---|
| `Light` | Cantrip | No / No | Illumination aura on object (20 ft bright / +20 ft dim). Touch one Large or smaller object. Exclude anything worn or carried by someone else. No DEX save |
| `Fire Bolt` | Cantrip | No / No | Ranged Spell Attack, `1d10` Fire (scales at L5/11/17) |
| `Cure Wounds` | 1 | No / No | Touch heal `2d8 + spellMod` (2024 buff from `1d8`!), `+2d8`/slot level |
| `Shield` | 1 | No / No | Reaction on hit / Magic Missile; `+5 AC` until start of next turn |
| `Magic Missile` | 1 | No / No | 3 auto-hit darts, `1d4 + 1` Force each (blocked by `Shield`), `+1` dart/slot |
| `Bless` | 1 | **Yes** / No | Up to 3 targets add `+1d4` to Attack Rolls & Saving Throws |
| `Healing Word` | 1 | No / No | Bonus Action, 60 ft, `2d4 + spellMod` (2024 buff from `1d4`!), `+2d4`/slot |
| `Burning Hands` | 1 | No / No | 15-ft Cone, DEX save, `3d6` Fire (half on success), `+1d6`/slot |
| `Faerie Fire` | 1 | **Yes** / No | 20-ft Cube, DEX save; outline objects and creatures that fail the save. No benefit from Invisible. Attack Advantage requires seeing that target |
| `Thunderwave` | 1 | No / No | 15-ft Cube, CON save, failed save deals `2d8` Thunder and pushes 10 ft away (check grapple release). Success halves damage, no push |
