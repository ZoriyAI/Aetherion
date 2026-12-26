# D&D 2024 (SRD 5.2.1) vs D&D 2014 (SRD 5.1) — High-Leakage Deltas

LLM pretraining heavily favors 2014 rules. Always verify these exact 2024 rules before writing code or tests in Aetherion.

| Subsystem | D&D 2014 (DO NOT USE) | D&D 2024 / SRD 5.2.1 (REQUIRED) |
|---|---|---|
| Ability Score Increases | Tied to Race | Tied to **Background** (`+2/+1` or `+1/+1/+1`) + **Origin Feat** |
| Terminology | Race | **Species** |
| Long Rest Hit Dice | Regain up to **half** of max Hit Dice | Regain **ALL** spent Hit Dice |
| Exhaustion | 6-row table (Disadv checks, half speed, Disadv attacks/saves, half HP, speed 0, death) | **Levels 1–6**: `-2 * level` to all d20 Tests, `-5 * level` ft Speed; **Death at level 6**; Long Rest removes 1 level |
| Surprise | Surprised creature cannot move/act on turn 1 | **Disadvantage on Initiative** roll (no skipped turn) |
| Invisible | No initiative bonus | **Advantage on Initiative**, Advantage on attacks, attacks against have Disadvantage (unless attacker can see target) |
| Incapacitated | No initiative penalty | **Disadvantage on Initiative**, no Actions/Bonus Actions/Reactions, breaks Concentration |
| Stunned | Cannot move; Incapacitated | **CAN move** in 2024; Incapacitated; auto-fail STR/DEX saves; attacks against have Advantage |
| Petrified | Unaware of surroundings | **NO "Unaware"** clause in 2024; Incapacitated, Speed 0, resist all damage, immune Poison/Poisoned |
| Grapple / Shove | Contested Athletics vs Athletics/Acrobatics | Part of **Unarmed Strike**: target makes **STR or DEX saving throw** vs `8 + STR mod + PB` |
| Multiple Spells per Turn | Bonus Action spell restricts Action spell to cantrip | **At most 1 spell with a spell slot per turn** (free/cantrip/item/trait casts without spending a slot do not conflict) |
| Weapon Mastery | Did not exist | **8 masteries** (`Cleave`, `Graze`, `Nick`, `Push`, `Sap`, `Slow`, `Topple`, `Vex`) resolved by combat phase |
| Monster Attack Syntax | `Melee Weapon Attack: +X to hit...` | `Melee Attack Roll: +X, reach 5 ft. Hit: ...` |
| Monster Roster (SRD) | `Goblin`, `Orc`, `Bugbear`, `Hobgoblin` | `Goblin Warrior`, `Goblin Boss`, `Goblin Minion`, `Tough`; `Orc` is a PHB Species |
