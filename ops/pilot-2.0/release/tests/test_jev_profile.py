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
        self.base = Path(tempfile.mkdtemp(prefix="aetherion-jev-profile-"))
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

    def test_modes_are_optional_and_independent(self):
        key = self.base / "jev.key"
        key.write_text("synthetic", encoding="utf-8")
        for parley in (None, "off", "observe", "advise"):
            for social in (None, "off", "observe", "advise"):
                with self.subTest(parley=parley, social=social):
                    profile = {"enabled": True, "model": "typesafe/jev-1.16", "keyFile": "jev.key"}
                    if parley is not None:
                        profile["parleyMode"] = parley
                    if social is not None:
                        profile["socialMode"] = social
                    self.config.write_text(json.dumps(profile), encoding="utf-8")
                    result = self.prepare()
                    self.assertEqual(0, result.returncode, result.stderr)
                    resolved = Path(result.stdout.strip())
                    expected = dict(profile, keyFile=str(key))
                    self.assertEqual(expected, json.loads(resolved.read_text()))
                    self.assertEqual(0o600, resolved.stat().st_mode & 0o777)

    def test_unknown_fields_and_invalid_modes_fail_before_runtime_write(self):
        for field, value in (("socialMode", None), ("socialMode", "enabled"),
                             ("socialMode", False), ("socialMode", []),
                             ("parleyMode", None), ("parleyMode", "enabled"),
                             ("unexpected", "off")):
            with self.subTest(field=field, value=value):
                profile = json.loads((ROOT / "jev-template.json").read_text())
                profile[field] = value
                self.config.write_text(json.dumps(profile))
                result = self.prepare()
                self.assertEqual(1, result.returncode)
                self.assertFalse(self.runtime.exists())

    def test_config_size_is_bounded_before_and_after_key_resolution(self):
        key = self.base / "jev.key"
        key.write_text("synthetic", encoding="utf-8")
        original = self.config.read_text()
        self.config.write_text(original + " " * (4097 - len(original.encode("utf-8"))))
        self.assertEqual(1, self.prepare().returncode)
        self.assertFalse(self.runtime.exists())
        self.config.write_text(original + " " * (4096 - len(original.encode("utf-8"))))
        result = self.prepare()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertLessEqual(Path(result.stdout.strip()).stat().st_size, 4096)

    def test_resolved_key_path_cannot_exceed_kotlin_config_limit(self):
        parent = self.base
        while len(str(parent)) + len("/jev.key") < 4000:
            length = min(200, 4000 - len(str(parent)) - len("/jev.key") - 1)
            parent = parent / ("p" * length)
            parent.mkdir()
        key = parent / "jev.key"
        key.write_text("synthetic")
        result = self.prepare(key)
        self.assertEqual(1, result.returncode, result.stderr)
        self.assertIn("Resolved Jev config exceeds 4096 bytes", result.stderr)
        self.assertFalse(self.runtime.exists())

    def test_invalid_profile_fails(self):
        self.config.write_text('{"enabled":true,"model":"unexpected"}')
        self.assertEqual(1, self.prepare().returncode)


class ConfigureJevTest(unittest.TestCase):
    def setUp(self):
        self.base = Path(tempfile.mkdtemp(prefix="aetherion-configure-jev-"))
        self.script = self.base / "configure-jev.py"
        self.script.write_text((ROOT / "configure-jev.py").read_text())
        (self.base / "config").mkdir()
        self.target = self.base / "config" / "jev.json"
        self.profile = {"enabled": True, "model": "typesafe/jev-1.16", "keyFile": "jev.key", "parleyMode": "advise"}
        self.target.write_text(json.dumps(self.profile))
        self.key = self.target.with_name("jev.key")

    def configure(self, *args):
        code = ("import getpass, runpy, sys; "
                "getpass.getpass = lambda _: 'sk-or-v1-' + 'x' * 45; "
                "sys.argv = sys.argv[1:]; runpy.run_path(sys.argv[0], run_name='__main__')")
        return subprocess.run([sys.executable, "-B", "-c", code, str(self.script), *args],
                              cwd=self.base.parent, text=True, capture_output=True)

    def test_social_flag_preserves_legacy_parley_mode(self):
        result = self.configure("--social-mode", "observe")
        self.assertEqual(0, result.returncode, result.stderr)
        expected = dict(self.profile, socialMode="observe")
        self.assertEqual(expected, json.loads(self.target.read_text()))
        self.assertEqual(0o600, self.key.stat().st_mode & 0o777)
        self.assertNotIn("sk-or-v1-", result.stdout + result.stderr)

    def test_flags_set_modes_independently(self):
        result = self.configure("--mode", "off", "--social-mode", "advise")
        self.assertEqual(0, result.returncode, result.stderr)
        expected = dict(self.profile, parleyMode="off", socialMode="advise")
        self.assertEqual(expected, json.loads(self.target.read_text()))

    def test_legacy_flag_preserves_explicit_social_mode(self):
        self.profile["socialMode"] = "observe"
        self.target.write_text(json.dumps(self.profile))
        result = self.configure("--mode", "advise")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(self.profile, json.loads(self.target.read_text()))

    def test_omitted_flags_preserve_legacy_profile_bytes(self):
        before = self.target.read_bytes()
        result = self.configure()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(before, self.target.read_bytes())

    def test_existing_key_and_profile_are_left_unchanged(self):
        self.key.write_text("retained-synthetic-value")
        before = self.target.read_bytes()
        result = self.configure("--mode", "off", "--social-mode", "advise")
        self.assertNotEqual(0, result.returncode)
        self.assertEqual("retained-synthetic-value", self.key.read_text())
        self.assertEqual(before, self.target.read_bytes())

    def test_invalid_social_flag_does_not_write(self):
        before = self.target.read_bytes()
        result = self.configure("--social-mode", "enabled")
        self.assertNotEqual(0, result.returncode)
        self.assertEqual(before, self.target.read_bytes())
        self.assertFalse(self.key.exists())


if __name__ == "__main__":
    unittest.main()
