"""Release packaging preserves the artwork but never exports Blender's source path."""
import runpy
import unittest
from pathlib import Path

BUNDLE = runpy.run_path(str(Path(__file__).resolve().parents[1] / "build-bundle.py"))


class ArtworkMetadataTest(unittest.TestCase):
    def test_only_file_metadata_changes_in_blender_buttons(self):
        for name in ("Normal", "Hover", "Pressed", "Disabled"):
            source = BUNDLE["ROOT"] / "unreal/Content/TableArt" / f"Button{name}.png"
            original = source.read_bytes()
            published = BUNDLE["public_artwork"](original)
            self.assertNotIn(b"tEXtFile\0", published)
            self.assertEqual(published, BUNDLE["public_artwork"](published))
            # Keep every other byte, including IDAT, color profile and chunk CRCs.
            marker = original.find(b"tEXtFile\0")
            if marker == -1:
                self.assertEqual(original, published)
            else:
                size = int.from_bytes(original[marker-4:marker], "big")
                self.assertEqual(original[:marker-4] + original[marker+size+8:], published)

    def test_truncated_png_blocks_publication(self):
        with self.assertRaises(ValueError):
            BUNDLE["public_artwork"](b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0cIDAT")
