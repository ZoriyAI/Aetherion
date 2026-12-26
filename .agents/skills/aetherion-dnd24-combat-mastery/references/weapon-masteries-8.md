# 8 Weapon Masteries (SRD 5.2.1 / proposed ADR-0030 phased design)

Do **NOT** implement Weapon Masteries as a single `applyOnHit()` method — `GRAZE` fires on miss and `NICK` modifies action economy.

| Mastery | Trigger Phase | SRD 5.2.1 Weapons | Exact Mechanical Rule & Edge Cases |
|---|---|---|---|
| `CLEAVE` | On Hit (melee) | Greataxe, Halberd | Once per turn on melee hit, make 1 extra melee attack vs a 2nd creature within 5 ft of first target and within reach; do **not** add ability modifier to damage unless negative. |
| `GRAZE` | **On Miss** | Glaive, Greatsword | Deal damage equal to the ability modifier used for the attack (same damage type as weapon; min 0). Does **not** trigger on-hit effects. |
| `NICK` | **Action Economy** | Dagger, Light Hammer, Scimitar, Sickle | Extra attack from the `Light` property is made as part of the `Attack` action instead of a Bonus Action (1/turn; never grants a second extra attack). |
| `PUSH` | On Hit | Greatclub, Heavy Crossbow, Pike, Warhammer | Push target (Large or smaller, exclude Huge and Gargantuan) up to 10 ft straight away. Forced movement does **not** provoke Opportunity Attacks; **must** call `releaseBrokenGrapples()`. |
| `SAP` | On Hit | Flail, Longsword, Mace, Morningstar, Spear, War Pick | Target has Disadvantage on its **next attack roll** before the start of your next turn. |
| `SLOW` | On Hit + Damage (`>0`) | Club, Javelin, Light Crossbow, Longbow, Musket, Sling, Whip | Reduce target's Speed by 10 ft until start of your next turn. **Does not stack** with multiple `SLOW` hits. |
| `TOPPLE` | On Hit | Battleaxe, Lance, Maul, Quarterstaff, Trident | Target makes CON save (`DC = 8 + PB + attackAbilityMod`) or becomes `PRONE`. Save **must** allow `LegendaryResistance` if target has it. |
| `VEX` | On Hit + Damage (`>0`) | Blowgun, Dart, Handaxe, Hand Crossbow, Pistol, Rapier, Shortbow, Shortsword | Gain Advantage on your next attack roll against **that same target** before the end of your next turn. |
