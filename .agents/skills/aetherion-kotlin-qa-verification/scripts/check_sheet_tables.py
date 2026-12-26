"""Compare developer reference tables with the current Kotlin L1 declarations.

Run from the Aetherion root. This detects documentation drift, not rule correctness.
If Kotlin declarations change shape, fail closed and review this reader as well.
"""
import re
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
            f"Only in Kotlin: {sorted(set(expected) - set(actual))}\n"
            f"Only in skill: {sorted(set(actual) - set(expected))}"
        )
    print(f"PASS {label}: {len(actual)} rows")


def classes():
    text = (SERVER / "CharacterSheetClassRules.kt").read_text(encoding="utf-8")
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
    text = (RULES / "HeroArmor.kt").read_text(encoding="utf-8")
    rows = re.findall(
        r"^\s*([A-Z_]+)\(HeroArmorCategory\.(\w+), (\d+)(?:, (\d+))?"
        r"(?:, (?:stealthDisadvantage = )?(true|false))?\),", text, re.MULTILINE,
    )
    expected = [
        (name, category, ac, strength or "—", "yes" if stealth == "true" else "no")
        for name, category, ac, strength, stealth in rows
    ]
    actual = [tuple(row) for row in table("armor-ac-and-creation-2024.md")]
    compare("armor, category, AC, STR, stealth", expected, actual, 13)


if __name__ == "__main__":
    classes()
    armor()
