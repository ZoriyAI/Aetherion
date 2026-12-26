# D&D 2024 Armor AC Formulas & Hero Validation Rules

## 1. Armor Calculation Rules (13 Catalog Armor Rows)
- **Unarmored (default)**: `10 + DEX mod`
- **Barbarian Unarmored Defense**: `10 + DEX mod + CON mod` (works with Shield; no armor worn)
- **Monk Unarmored Defense**: `10 + DEX mod + WIS mod` (no armor, no Shield)
- **Light Armor** (Padded `11`, Leather `11`, Studded Leather `12`): `baseAC + DEX mod`
- **Medium Armor** (Hide `12`, Chain Shirt `13`, Scale Mail `14`, Breastplate `14`, Half Plate `15`): `baseAC + min(DEX mod, 2)`
- **Heavy Armor** (Ring Mail `14`, Chain Mail `16`, Splint `17`, Plate `18`): `baseAC` (no DEX mod; check STR threshold or `-10 ft` speed penalty)
- **Shield** grants +2 AC only with shield training. Without training the shield adds zero. Shield use alone does not apply the untrained suit penalties. Only one shield can be wielded.
- **Non-proficient Armor Penalty**: Disadvantage on any STR/DEX d20 Test and cannot cast spells.

## 2. Level-1 Creation Validation Gates (`CharacterSheetV1`)
1. Base ability scores: Standard Array (`15, 14, 13, 12, 10, 8`), Point Buy (27 pts, 8–15), or logged `4d6 drop lowest` roll.
2. Background ASI: exactly `+2/+1` (to 2 distinct abilities) OR `+1/+1/+1` (to 3 distinct abilities) from the Background's listed 3 abilities; no score may exceed `20`.
3. Every skill/tool/weapon/armor/save proficiency is explicitly stored and validated against class + background + species rules — **zero silent omissions**.

## Reviewed catalog matrix · SRD 5.2.1 page 92

The shield row specifies a bonus. Every other row specifies a base. Below the listed Strength score, subtract 10 feet of speed. Medium armor uses the actual DEX modifier if it is negative. Test DEX −2, +2 and +4. A Stealth penalty applies to Dexterity (Stealth). Use HeroArmorRules for the selected defense formula.

| HeroArmor | Category | AC | Minimum STR to avoid slowdown | Stealth disadvantage |
|---|---|---|---|---|
| `PADDED` | LIGHT | 11 | — | yes |
| `LEATHER` | LIGHT | 11 | — | no |
| `STUDDED_LEATHER` | LIGHT | 12 | — | no |
| `HIDE` | MEDIUM | 12 | — | no |
| `CHAIN_SHIRT` | MEDIUM | 13 | — | no |
| `SCALE_MAIL` | MEDIUM | 14 | — | yes |
| `BREASTPLATE` | MEDIUM | 14 | — | no |
| `HALF_PLATE` | MEDIUM | 15 | — | yes |
| `RING_MAIL` | HEAVY | 14 | — | yes |
| `CHAIN_MAIL` | HEAVY | 16 | 13 | yes |
| `SPLINT` | HEAVY | 17 | 15 | yes |
| `PLATE` | HEAVY | 18 | 15 | yes |
| `SHIELD` | SHIELD | 2 | — | no |
