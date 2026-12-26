# All 15 Official Conditions (SRD 5.2.1) & Aetherion Status

Verify every condition implementation against `SRD_CC_v5.2.1.pdf` (pages 177–191). Never omit `Exhaustion` (15 total, NOT 14).

| # | Condition | SRD 5.2.1 Core Effects | Imported observations at `403a3be + C` (recheck each clause, not acceptance) |
|---|---|---|---|
| 1 | `BLINDED` | Auto-fail sight checks; Disadvantage on attacks; attacks against have Advantage | `PARTIAL` (sight/attack) |
| 2 | `CHARMED` | Cannot attack or target charmer with harmful effects; charmer has Advantage on social checks | `PASS` (source-bound) |
| 3 | `DEAFENED` | Auto-fail hearing checks (`RequiredSense.HEARING`) | `PASS` |
| 4 | `EXHAUSTION` | Levels 1–6: `-2 * level` to d20 Tests, `-5 * level` ft Speed, Death at 6; Long Rest `-1` | `PASS` (2024 formula) |
| 5 | `FRIGHTENED` | Disadvantage on checks & attacks while source is in LOS; cannot willingly move closer to source | `PARTIAL` (needs source LOS movement block) |
| 6 | `GRAPPLED` | Speed 0; attacks against targets other than the grappler have Disadvantage; ends if grappler is Incapacitated or effect moves target out of reach | `PASS` (`releaseBrokenGrapples` fixed in `0002`) |
| 7 | `INCAPACITATED` | No Actions/Bonus Actions/Reactions; breaks Concentration; Disadvantage on Initiative | `PARTIAL` (Initiative Disadvantage pending) |
| 8 | `INVISIBLE` | Advantage on Initiative; Advantage on attacks; attacks against have Disadvantage (unless seen) | `PARTIAL` (Initiative / special sight pending) |
| 9 | `PARALYZED` | Incapacitated; Speed 0; attacks against have Advantage; auto-fail STR/DEX saves; attacks within 5 ft auto-crit on hit | `PASS` |
| 10 | `PETRIFIED` | Incapacitated; Speed 0; attacks against have Advantage; auto-fail STR/DEX saves; resist all damage; immune to the Poisoned condition, resistant to Poison damage; **NO Unaware in 2024** | `PASS` |
| 11 | `POISONED` | Disadvantage on attack rolls and ability checks (multi-instance tracked) | `PASS` |
| 12 | `PRONE` | Crawl (extra movement cost); Disadvantage on attacks; attacks within 5 ft have Advantage, beyond 5 ft have Disadvantage | `PARTIAL` (5 ft vs >5 ft distance rule) |
| 13 | `RESTRAINED` | Speed 0; Disadvantage on attacks & DEX saves; attacks against have Advantage | `PASS` |
| 14 | `STUNNED` | Incapacitated; auto-fail STR/DEX saves; attacks against have Advantage; **CAN move in 2024** | `PASS` |
| 15 | `UNCONSCIOUS` | Incapacitated; Speed 0; attacks against have Advantage; Prone; Unaware; drops held items; auto-fail STR/DEX saves; 5 ft auto-crit | `PASS` |
