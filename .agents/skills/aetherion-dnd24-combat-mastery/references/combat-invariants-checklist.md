# Aetherion Combat Invariants & Regression Checklist

Every combat PR must preserve these verified invariants from Audits 1–3:

1. **No Stale Legendary Resistance (`GEM3-001`)**
   - Pending failed save token is valid **only** for the immediate save resolution window.
   - Any subsequent unrelated command (`MoveActor`, `Heal`, `DealDamage`, next turn) must clear the pending save token so `useLegendaryResistance` cannot retroactively rewrite history.
2. **Overflow-Safe Math (`GEM3-002`)**
   - Use `Long` intermediates or safe clamping in contested checks (`CombatChecks.contested`) and damage scaling so `Int.MAX_VALUE` inputs never throw `ArithmeticException`.
3. **Grapple Integrity After World/Forced Movement (`GEM3-002`)**
   - After `Effect.World`, `PUSH`, teleportation, or grappler becoming `INCAPACITATED`, invoke `releaseBrokenGrapples()` to drop `GRAPPLED` when targets leave reach or grappler cannot maintain hold.
4. **Damage Resolution Order**
   - Apply flat modifiers -> Immunity (0) -> Resistance (`floor(dmg / 2)`) -> Vulnerability (`dmg * 2`). Multiple resistances/vulnerabilities to the same type never stack.
5. **Bounded LLM Safeguards (Pattern from Hearthbound)**
   - Never allow narrative/AI tool calls to bypass HP bounds, grant unbounded XP/gold, or mutate combat state outside typed commands.
6. **Mutation-Test Discipline**
   - For every bug fix or new rule, confirm that reverting a single condition/guard breaks at least one targeted JUnit test (`exit != 0`).

7. **Mastery eligibility (T-07)**. An unmastered weapon cannot activate its rider. Mutate the once-per-turn guard on Nick and the size limit on Push independently. Test a Large target at the boundary and a Huge target just beyond it. A rejected rider never converts a valid hit to a miss.
