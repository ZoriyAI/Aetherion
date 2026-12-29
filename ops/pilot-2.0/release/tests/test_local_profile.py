import json
from pathlib import Path
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[1]


class LocalProfileTest(unittest.TestCase):
    def test_release_defaults_match_the_current_local_server(self):
        script = 'source "$1"; printf "%s\\n" "$AETHERION_PREVIEW_PORT" "$AETHERION_AI_PORT" "$AETHERION_AI_MODEL" "$AETHERION_CAMPAIGN" "$AETHERION_RECALL" "$AETHERION_CAMPAIGN_STREAM" "$AETHERION_STORY_METRICS" "$AETHERION_JEV_ENABLED"'
        values = subprocess.check_output(
            ["bash", "-c", script, "profile-test", str(ROOT / "server.env")], text=True
        ).splitlines()
        self.assertEqual(["18939", "8080", "qwen4-local", "1", "1", "1", "1", "1"], values)

    def test_jev_template_has_only_a_key_file_reference(self):
        profile = json.loads((ROOT / "jev-template.json").read_text(encoding="utf-8"))
        self.assertTrue(profile["enabled"])
        self.assertEqual("jev.key", profile["keyFile"])
        self.assertEqual("advise", profile["parleyMode"])
        self.assertEqual("advise", profile["socialMode"])
        self.assertEqual({"enabled", "model", "keyFile", "parleyMode", "socialMode"}, set(profile))

    def test_alternate_architect_profile_is_documented_and_forwarded(self):
        docs = (ROOT / "CONFIGURATION-RU.md").read_text(encoding="utf-8")
        launcher = (ROOT / "start.sh").read_text(encoding="utf-8")
        builder = (ROOT / "build-bundle.py").read_text(encoding="utf-8")
        for name in ("AETHERION_ARCHITECT_AI_PORT", "AETHERION_ARCHITECT_AI_MODEL", "AETHERION_ARCHITECT_AI_KEY_FILE"):
            self.assertIn(name, docs)
            self.assertIn(name, launcher)
        self.assertIn('environment += "AETHERION_AI_KEY_FILE="', builder)
        self.assertNotIn("environment += \"AETHERION_LOCAL_GATEWAY_KEY_FILE=\"", builder)


if __name__ == "__main__":
    unittest.main()
