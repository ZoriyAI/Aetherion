import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class JevProfileTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.base = Path(self.directory.name)
        self.config = self.base / "jev.json"
        self.config.write_text((ROOT / "jev-template.json").read_text(), encoding="utf-8")
        self.runtime = self.base / "runtime"

    def prepare(self, override=None):
        env = dict(os.environ)
        env.pop("AETHERION_JEV_KEY_FILE", None)
        if override:
            env["AETHERION_JEV_KEY_FILE"] = str(override)
        return subprocess.run([sys.executable, "-B", str(ROOT / "prepare-jev.py"),
                               str(self.config), str(self.runtime)],
                              text=True, capture_output=True, env=env)

    def test_missing_key_leaves_game_without_jev(self):
        self.assertEqual(3, self.prepare().returncode)
        self.assertFalse(self.runtime.exists())

    def test_relative_key_resolved_without_copying_contents(self):
        key = self.base / "jev.key"
        key.write_text("synthetic-test-value", encoding="utf-8")
        result = self.prepare()
        self.assertEqual(0, result.returncode, result.stderr)
        resolved = Path(result.stdout.strip())
        profile = json.loads(resolved.read_text())
        self.assertEqual(str(key), profile["keyFile"])
        self.assertNotIn("synthetic-test-value", resolved.read_text())
        self.assertEqual("advise", profile["parleyMode"])

    def test_override_and_disabled_profile(self):
        key = self.base / "other.key"
        key.write_text("synthetic", encoding="utf-8")
        result = self.prepare(key)
        self.assertEqual(0, result.returncode)
        self.assertEqual(str(key), json.loads(Path(result.stdout.strip()).read_text())["keyFile"])
        profile = json.loads(self.config.read_text())
        profile["enabled"] = False
        self.config.write_text(json.dumps(profile))
        self.assertEqual(3, self.prepare(key).returncode)

    def test_invalid_profile_fails(self):
        self.config.write_text('{"enabled":true,"model":"unexpected"}')
        self.assertEqual(1, self.prepare().returncode)


if __name__ == "__main__":
    unittest.main()
