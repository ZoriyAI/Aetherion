"""Compare developer references with Kotlin choices and the pinned SQLite catalog.

Run from the Aetherion root. This detects documentation drift, not rule correctness.
If Kotlin declarations change shape, fail closed and review this reader as well.
"""
import hashlib
import json
import re
import sqlite3
from pathlib import Path

REF = Path(".agents/skills/aetherion-dnd24-character-builder/references")
SERVER = Path("pilot-v2/server-app/src/main/kotlin/ai/aetherion/server")
RULES = Path("pilot-v2/core-rules/src/main/kotlin/ai/aetherion/rules")


def table(filename):
    for line in (REF / filename).read_text(encoding="utf-8").splitlines():
        if line.startswith("| ") and "`" in line:
            yield [value.strip(" `") for value in line.strip("|").split("|")]


def compare(label, expected, actual, size):
    if len(expected) != size or len(actual) != size or sorted(expected) != sorted(actual):
        raise SystemExit(
            f"{label} mismatch (expected {size} rows)\n"
            f"Only in authoritative source: {sorted(set(expected) - set(actual))}\n"
            f"Only in skill: {sorted(set(actual) - set(expected))}"
        )
    print(f"PASS {label}: {len(actual)} rows")


def classes():
    text = (SERVER / "character/sheet/CharacterSheetClassRules.kt").read_text(encoding="utf-8")
    expected = re.findall(
        r"ClassBasis\.(\w+) to traits\(\s*(\d+),\s*CheckAbility\.(\w+),\s*CheckAbility\.(\w+),",
        text,
    )
    actual = []
    for _, name, die, hp, saves, _features in table("classes-12-l1-matrix.md"):
        if hp != f"{die.removeprefix('d')} + CON" or not die.startswith("d"):
            raise SystemExit(f"Unexpected L1 HP formula for {name}: {hp}")
        actual.append((name.upper(), die[1:], *saves.split(", ")))
    compare("class, hit die, saves", expected, actual, 12)


def armor():
    text = (RULES / "combat/equipment/HeroArmor.kt").read_text(encoding="utf-8")
    text = re.sub(r"//[^\n]*|/\*.*?\*/", "", text, flags=re.DOTALL)
    rows = re.findall(r'^\s*([A-Z_]+)\(HeroArmorCategory\.(\w+), BlueprintId\("([^"\n]+)"\)\),', text, re.MULTILINE)
    if len(rows) != 13 or len({row[2] for row in rows}) != 13:
        raise SystemExit("FAIL armor choices must bind 13 unique catalog IDs")
    if re.search(r"val\s+(?:baseAc|strength|stealthDisadvantage)\b", text):
        raise SystemExit("FAIL armor enum duplicates catalog numeric facts")
    database = Path("pilot-v2/data/catalog-v2.sqlite").resolve()
    expected_hash = json.loads(Path("pilot-v2/data/verified.json").read_text(encoding="utf-8"))["sha256"]
    if hashlib.sha256(database.read_bytes()).hexdigest() != expected_hash:
        raise SystemExit("FAIL immutable armor catalog checksum")
    expected = []
    with sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True) as connection:
        connection.execute("PRAGMA query_only=ON")
        for name, category, identity in rows:
            records = connection.execute(
                "SELECT c.domain,c.admission,m.base_ac,m.str_minimum,m.stealth_disadvantage,"
                "m.adds_dex_mod,m.dex_mod_cap,m.is_bonus_ac FROM catalog_entities c "
                "JOIN mech_equipment m ON m.entity_id=c.entity_id WHERE c.entity_id=? AND m.domain='armor'",
                (identity,),
            ).fetchall()
            if len(records) != 1:
                raise SystemExit(f"FAIL missing unique armor record: {identity}")
            domain, admission, ac, strength, stealth, adds_dex, cap, bonus = records[0]
            if domain != "armor" or admission != "accepted" or ac is None or stealth not in (0, 1):
                raise SystemExit(f"FAIL incomplete/unaccepted armor record: {identity}")
            expected_dex = int(category in ("LIGHT", "MEDIUM"))
            valid_cap = cap == 2 if category == "MEDIUM" else cap is None or (not expected_dex and cap == 0)
            if adds_dex != expected_dex or bonus != int(category == "SHIELD") or not valid_cap:
                raise SystemExit(f"FAIL armor category/facts mismatch: {identity}")
            expected.append((name, category, str(ac), str(strength) if strength is not None else "—", "yes" if stealth else "no"))
    actual = [tuple(row) for row in table("armor-ac-and-creation-2024.md")]
    compare("immutable catalog armor, category, AC, STR, stealth", expected, actual, 13)


def kotlin_source(path: Path) -> str:
    # Reference checks concern executable declarations, not examples in comments/strings.
    text = path.read_text(encoding="utf-8")
    return re.sub(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"', " ", text, flags=re.DOTALL)


def check_extra_sheet_invariants() -> None:
    root = Path(__file__).resolve().parents[4]
    rules_kt = kotlin_source(root / "pilot-v2/core-rules/src/main/kotlin/ai/aetherion/rules/combat/equipment/HeroArmorRules.kt")
    required_fragments = [
        ("Catalog medium armor DEX cap", "minOf(armor.dexModifierCap.value, dexterity)"),
        ("Catalog shield bonus", "table[HeroArmor.SHIELD].baseAc.value"),
        ("Shield training gate", "if (shield && HeroArmorCategory.SHIELD in training)"),
        ("Heavy armor STR speed penalty (-10 ft)", "if (scores.strength.value < requiredStrength) 10 else 0"),
        ("Untrained armor spellcasting lock", "!untrained"),
        ("Shared ability modifier", "import ai.aetherion.domain.modifier"),
        ("Unarmored Dexterity", "val dexterity = scores.dexterity.modifier()"),
        ("Barbarian Unarmored Defense", "CharacterSheetDefense.BARBARIAN -> scores.constitution.modifier()"),
        ("Monk Unarmored Defense", "CharacterSheetDefense.MONK -> scores.wisdom.modifier()"),
    ]
    for label, frag in required_fragments:
        if frag not in rules_kt:
            raise SystemExit(f"FAIL HeroArmorRules invariant missing: {label} ({frag!r})")
    print(f"PASS HeroArmorRules invariants: {len(required_fragments)} rules")

    class_kt = kotlin_source(root / "pilot-v2/server-app/src/main/kotlin/ai/aetherion/server/character/sheet/CharacterSheetClassRules.kt")
    expected_counts = {
        "BARBARIAN": 2, "BARD": 3, "CLERIC": 2, "DRUID": 2, "FIGHTER": 2, "MONK": 2,
        "PALADIN": 2, "RANGER": 3, "ROGUE": 4, "SORCERER": 2, "WARLOCK": 2, "WIZARD": 2,
    }
    found_counts = {}
    seen_counts = set()
    for m in re.finditer(
        r"ClassBasis\.([A-Z]+)\s+to\s+traits\(\s*\d+,\s*CheckAbility\.[A-Z]+,\s*CheckAbility\.[A-Z]+,\s*(\d+),",
        class_kt,
    ):
        if m.group(1) in seen_counts:
            raise SystemExit(f"FAIL duplicate class skill-count declaration: {m.group(1)}")
        seen_counts.add(m.group(1))
        found_counts[m.group(1)] = int(m.group(2))
    if found_counts != expected_counts:
        raise SystemExit(f"FAIL class skill counts mismatch: found={found_counts} expected={expected_counts}")
    print(f"PASS class skill counts: {len(found_counts)} classes")

    choices_kt = kotlin_source(root / "pilot-v2/server-app/src/main/kotlin/ai/aetherion/server/character/sheet/CharacterSheetChoices.kt")
    expected_bgs = [
        ("ACOLYTE", "Skill.INSIGHT", "Skill.RELIGION"),
        ("CRIMINAL", "Skill.SLEIGHT_OF_HAND", "Skill.STEALTH"),
        ("SAGE", "Skill.ARCANA", "Skill.HISTORY"),
        ("SOLDIER", "Skill.ATHLETICS", "Skill.INTIMIDATION"),
    ]
    for bg, s1, s2 in expected_bgs:
        if f"{bg}(setOf({s1}, {s2})" not in choices_kt:
            raise SystemExit(f"FAIL CharacterSheetBackground mismatch for {bg}")
    print(f"PASS CharacterSheetBackground rows: {len(expected_bgs)} backgrounds")

def main() -> int:
    classes()
    armor()
    check_extra_sheet_invariants()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
