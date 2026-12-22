"""Emit deterministic references from the digest-pinned v10 simulator with the rounding correction.

This adapter executes neither the Monte Carlo main nor copied encounter formulas.
Run through strict-v10-parity.test.ts, which also checks the source before/after.
"""

import ast
import inspect
import hashlib
import json
import runpy
import sys
from dataclasses import replace
from pathlib import Path


SOURCE_SHA256 = "3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9"


def matrix_inputs(reference):
    """Read the concrete fixtures from the pinned main, without changing the RNG."""
    nodes = ast.parse(inspect.getsource(reference["main"])).body[0].body
    return {n.targets[0].id: ast.literal_eval(n.value) for n in nodes
            if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name)
            and n.targets[0].id in ("PARTIES", "TARGETS", "TRIALS")}


def main():
    source = Path(sys.argv[1])
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise RuntimeError("Private v10 Python source SHA256 mismatch before execution")
    reference = runpy.run_path(str(source), run_name="v10_parity_reference")
    build = reference["build_hero"]
    compute = reference["compute_hero_metrics_v9"]
    spawn = reference["spawn_encounter"]
    classes = reference["ALL_12_CLASSES"]
    difficulties = ["Low", "Moderate", "High", "Boss"]
    heroes, hero_ids, sheets, metrics, encounters = [], {}, [], [], []

    def dice(value):
        return dict(zip(("count", "sides", "flat"), value))

    def register(hero, key):
        index = len(heroes)
        heroes.append(hero)
        hero_ids[key] = index
        sheets.append({
            "cls": hero.cls, "level": hero.level, "maxHp": hero.max_hp,
            "tempHp": hero.temp_hp, "ac": hero.ac, "atkBonus": hero.atk_bonus,
            "attacksPerAction": hero.attacks_per_action,
            "weaponDice": dice(hero.weapon_dice),
            "bonusDice": dict(zip(("count", "sides"), hero.bonus_dice)),
            "burstDice": dice(hero.burst_dice), "burstUses": hero.burst_uses,
            "healDice": dice(hero.heal_dice), "healUses": hero.heal_uses,
            "potions": hero.potions, "auraTempHpPerTurn": hero.aura_temp_hp,
            "resistancePhys": hero.resistance_phys,
            "attunedItems": [{"charges": item.charges, "wandDice": dice(item.wand_dice)}
                             for item in hero.attuned_items],
        })
        # Both normal operating points and the two independent hit-probability clamps.
        for enemy_ac, enemy_atk, is_hb in [(12, 3, False), (16, 8, True),
                                          (100, -100, False), (-100, 100, True)]:
            metrics.append([index, enemy_ac, enemy_atk, is_hb,
                            *compute(hero, enemy_ac, enemy_atk, is_hb)])
        return index

    profiles = [(False, False), (True, False), (False, True), (True, True)]
    for level in range(1, 21):
        for size in [1, 2, 3, 4, 6]:
            for cls in classes:
                for geared, wand in profiles:
                    register(build(cls, level, size, geared, wand),
                             (cls, level, size, geared, wand))

    # Author-built sheets with resource, resistance, zero-dice and fractional-cap edges.
    seed = build("Wizard", 5, 1, True, True)
    edge_changes = [
        {"weapon_dice": (0, 6, 0), "bonus_dice": (0, 6), "burst_uses": 0,
         "attuned_items": [], "heal_uses": 0, "potions": 0},
        *[{"burst_uses": n} for n in [0, 1, 2, 3, 100]],
        *[{"heal_uses": n, "potions": n} for n in [0, 1, 1.5, 2, 100]],
        {"temp_hp": 100, "aura_temp_hp": 20, "resistance_phys": True},
        {"attuned_items": [replace(seed.attuned_items[0], charges=0)]},
        {"attuned_items": [replace(seed.attuned_items[0], charges=1)] * 3},
        {"attuned_items": [replace(seed.attuned_items[0], charges=1, wand_dice=(12, 12, 20)),
                           replace(seed.attuned_items[0], charges=1, wand_dice=(1, 4, 0))]},
    ]
    for index, change in enumerate(edge_changes):
        register(replace(seed, **change), ("edge", index))

    groups = {f"Solo:{cls}": [cls] for cls in classes}
    # main() uses a different party roster than the legacy BALANCED_PARTIES.
    groups.update(matrix_inputs(reference)["PARTIES"])
    groups.update({"Duo2": ["Paladin", "Wizard"],
                   "Trio3": ["Monk", "Ranger", "Rogue"],
                   "Party6": classes[:6]})
    canonical_count = 0
    for group, members in groups.items():
        for level in range(1, 21):
            for geared, wand in profiles:
                indices = [hero_ids[(cls, level, len(members), geared, wand)] for cls in members]
                party = [heroes[index] for index in indices]
                for difficulty in difficulties:
                    for rest in [0, 1, 2, 5]:
                        canonical = (group not in ("Duo2", "Trio3", "Party6")
                                     and level in (1, 3, 5, 8) and geared == (level >= 3)
                                     and not wand and rest == 0)
                        canonical_count += int(canonical)
                        # Compare every field common to the two spawn contracts. Python Enemy
                        # has legendary_actions, but no legendaryResistances or lair flag.
                        enemies = [{"name": e.name, "role": e.role, "maxHp": e.max_hp,
                                    "ac": e.ac, "dexMod": e.dex_mod, "atkBonus": e.atk_bonus,
                                    "damageDice": dice(e.dmg_dice)}
                                   for e in spawn(level, len(party), difficulty, rest, party)]
                        encounters.append({"id": f"{group}/L{level}/{difficulty}/rest{rest}/gear{int(geared)}/wand{int(wand)}",
                                           "level": level, "difficulty": difficulty, "rest": rest,
                                           "party": indices, "canonical": canonical, "expected": enemies})

    budgets = json.load(sys.stdin)
    damage = []
    for raw in range(79):
        for threshold in [0, 15]:
            for flat in [0, 5]:
                for mask in range(32):
                    value = reference["resolve_final_damage_2024_py"](
                        raw, threshold, bool(mask & 1), flat, bool(mask & 2),
                        bool(mask & 4), bool(mask & 8), bool(mask & 16))
                    dc = None if value == 0 else min(30, max(10, value // 2))
                    damage.append([raw, threshold, flat, mask, value, dc])
    output = {"damage": damage,"sourceSha256": SOURCE_SHA256, "classes": classes, "sheets": sheets,
              "metrics": metrics, "encounters": encounters, "canonicalCount": canonical_count,
              "dice": [dice(reference["dpr_to_dice"](budget)) for budget in budgets]}
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise RuntimeError("Private v10 Python source SHA256 changed during comparison")
    print(json.dumps(output, separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
