"""Focused validator mutations. Keeps every isolated fixture and result outside Git."""
import hashlib
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SHEET = Path(".agents/skills/aetherion-kotlin-qa-verification/scripts/check_sheet_tables.py")
PACK = Path(".agents/skills/aetherion-dnd24-rules-core/scripts/validate_skill_pack.py")
ARMOR_RULES = Path("pilot-v2/core-rules/src/main/kotlin/ai/aetherion/rules/combat/equipment/HeroArmorRules.kt")
CONDITIONS = Path(".agents/skills/aetherion-dnd24-rules-core/references/conditions-15-srd521.md")
OPENAI = Path(".agents/skills/aetherion-gm-session-contract/agents/openai.yaml")


class ValidatorMutationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.evidence = Path(tempfile.mkdtemp(prefix="validator-evidence-", dir=ROOT.parent))
        print(f"Retained validator fixtures: {cls.evidence}")

    def setUp(self):
        self.fixture = self.evidence / self._testMethodName
        shutil.copytree(ROOT / ".agents/skills", self.fixture / ".agents/skills")
        for relative in (ARMOR_RULES, ARMOR_RULES.with_name("HeroArmor.kt"), ARMOR_RULES.with_name("HeroArmorTable.kt"),
                         Path("pilot-v2/data/catalog-v2.sqlite"), Path("pilot-v2/data/verified.json"),
                         Path("pilot-v2/server-app/src/main/kotlin/ai/aetherion/server/character/sheet/CharacterSheetClassRules.kt"),
                         Path("pilot-v2/server-app/src/main/kotlin/ai/aetherion/server/character/sheet/CharacterSheetChoices.kt")):
            target = self.fixture / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / relative, target)

    def mutate(self, relative, old, new):
        target = self.fixture / relative
        text = target.read_text(encoding="utf-8")
        self.assertIn(old, text)
        target.write_text(text.replace(old, new, 1), encoding="utf-8")

    def run_validator(self, script, *args):
        result = subprocess.run([sys.executable, "-B", str(self.fixture / script), *args],
                                cwd=self.fixture, capture_output=True, text=True, check=False)
        (self.fixture / "result.txt").write_text(
            f"exit={result.returncode}\n{result.stdout}{result.stderr}", encoding="utf-8")
        return result

    def rejected(self, script, *args):
        result = self.run_validator(script, *args)
        self.assertNotEqual(0, result.returncode, result.stdout)
        self.assertNotIn("Traceback", result.stderr, result.stderr)

    def test_sheet_baseline(self):
        result = self.run_validator(SHEET)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn("PASS CharacterSheetBackground rows: 4 backgrounds", result.stdout)

    def test_pack_rejects_poison_damage_immunity_for_petrified(self):
        self.mutate(CONDITIONS, "resistant to Poison damage", "immune to Poison damage")
        self.rejected(PACK, ".agents/skills")

    def test_pack_rejects_old_petrified_awareness_clause(self):
        self.mutate(CONDITIONS, "**NO Unaware in 2024**", "**Unaware of surroundings**")
        self.rejected(PACK, ".agents/skills")

    def test_pack_baseline(self):
        result = self.run_validator(PACK, ".agents/skills")
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)

    def test_sheet_import_has_no_output_or_filesystem_reads(self):
        empty = self.fixture / "empty"
        empty.mkdir()
        loader = "import importlib.util; s=importlib.util.spec_from_file_location('validator', " + repr(str(self.fixture / SHEET)) + "); m=importlib.util.module_from_spec(s); s.loader.exec_module(m)"
        result = subprocess.run([sys.executable, "-B", "-c", loader], cwd=empty,
                                capture_output=True, text=True, check=False)
        (self.fixture / "result.txt").write_text(
            f"exit={result.returncode}\n{result.stdout}{result.stderr}", encoding="utf-8")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("", result.stdout + result.stderr)
        self.assertEqual([], list(empty.iterdir()))

    def test_sheet_rejects_changed_cap_despite_old_fragment_in_comment(self):
        self.mutate(ARMOR_RULES, "minOf(armor.dexModifierCap.value, dexterity)",
                    "minOf(3, dexterity) // minOf(armor.dexModifierCap.value, dexterity)")
        self.rejected(SHEET)

    def test_sheet_rejects_wrong_catalog_identity(self):
        self.mutate(ARMOR_RULES.with_name("HeroArmor.kt"), "armor:leather-armor", "armor:missing-row")
        self.rejected(SHEET)

    def test_sheet_rejects_changed_catalog_checksum(self):
        with sqlite3.connect(self.fixture / "pilot-v2/data/catalog-v2.sqlite") as connection:
            connection.execute("UPDATE mech_equipment SET base_ac=12 WHERE entity_id='armor:leather-armor'")
        self.rejected(SHEET)

    def test_sheet_reads_catalog_numbers_instead_of_enum_copies(self):
        database = self.fixture / "pilot-v2/data/catalog-v2.sqlite"
        with sqlite3.connect(database) as connection:
            connection.execute("UPDATE mech_equipment SET base_ac=12 WHERE entity_id='armor:leather-armor'")
        manifest = self.fixture / "pilot-v2/data/verified.json"
        values = json.loads(manifest.read_text())
        values["sha256"] = hashlib.sha256(database.read_bytes()).hexdigest()
        manifest.write_text(json.dumps(values))
        self.rejected(SHEET)

    def test_sheet_rejects_untrained_casting_despite_old_fragment_in_comment(self):
        self.mutate(ARMOR_RULES, "            !untrained,", "            true, // !untrained")
        self.rejected(SHEET)

    def test_pack_rejects_missing_condition_mentioned_only_in_prose(self):
        self.mutate(CONDITIONS, "| 1 | `BLINDED` |", "BLINDED was removed.\n<!-- | 1 | `BLINDED` |")
        self.rejected(PACK, ".agents/skills")

    def test_pack_rejects_duplicate_domain_row(self):
        target = self.fixture / CONDITIONS
        row = next(line for line in target.read_text().splitlines() if line.startswith("| 1 |"))
        target.write_text(target.read_text() + "\n" + row + "\n")
        self.rejected(PACK, ".agents/skills")

    def test_pack_rejects_condition_row_hidden_in_comment(self):
        target = self.fixture / CONDITIONS
        row = next(line for line in target.read_text().splitlines() if line.startswith("| 1 |"))
        self.mutate(CONDITIONS, row, "<!--\n" + row + "\n-->")
        self.rejected(PACK, ".agents/skills")

    def test_pack_rejects_condition_row_hidden_in_fence(self):
        target = self.fixture / CONDITIONS
        row = next(line for line in target.read_text().splitlines() if line.startswith("| 1 |"))
        self.mutate(CONDITIONS, row, "```markdown\n" + row + "\n```")
        self.rejected(PACK, ".agents/skills")

    def test_barbarian_cannot_use_monk_ability(self):
        self.mutate(ARMOR_RULES, "BARBARIAN -> scores.constitution.modifier()", "BARBARIAN -> scores.wisdom.modifier()")
        self.rejected(SHEET)

    def test_monk_cannot_use_barbarian_ability(self):
        self.mutate(ARMOR_RULES, "MONK -> scores.wisdom.modifier()", "MONK -> scores.constitution.modifier()")
        self.rejected(SHEET)

    def test_pack_rejects_commented_interface_key(self):
        self.mutate(OPENAI, "  display_name:", "  # display_name:")
        self.rejected(PACK, ".agents/skills")

    def test_pack_rejects_skill_prompt_prefix_collision(self):
        self.mutate(OPENAI, "$aetherion-gm-session-contract ", "$aetherion-gm-session-contract-extra ")
        self.rejected(PACK, ".agents/skills")


if __name__ == "__main__":
    unittest.main(verbosity=2)
