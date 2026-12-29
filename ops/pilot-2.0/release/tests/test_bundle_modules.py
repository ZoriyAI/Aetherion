"""An import that works in the checkout must still work after packaging."""
import re
import runpy
import unittest
from pathlib import Path

BUNDLE = runpy.run_path(str(Path(__file__).resolve().parents[1] / "build-bundle.py"))


class BundleModulesTest(unittest.TestCase):
    def test_lan_module_imports_are_in_the_package(self):
        files = set(BUNDLE["LAN_FILES"])
        missing = []
        for name in sorted(files):
            if not name.endswith(".mjs"):
                continue
            source = (BUNDLE["LAN"] / name).read_text(encoding="utf-8")
            for target in re.findall(r"""(?:from\s*|import\s*\(?\s*)['"]\./([^'"]+\.mjs)['"]""", source):
                if target not in files:
                    missing.append((name, target))
        self.assertEqual([], missing)


if __name__ == "__main__":
    unittest.main()
