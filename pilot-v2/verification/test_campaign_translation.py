"""Test the independent display oracle against fixed examples and changed mechanics."""
import runpy
import unittest
from pathlib import Path

render = runpy.run_path(str(Path(__file__).with_name("campaign-reference.py")))["rendered_translation"]


class ReferenceTranslation(unittest.TestCase):
    def test_ru_dice_preserve_name_punctuation_counts_and_ordinary_words(self):
        source = "1d4, 2d8 + d6. Текстd8 d8текст _d4 1D4"
        self.assertEqual(("d4", "1к4, 2к8 + к6. Текстd8 d8текст _d4 1D4"), render("ru", "d4", source))
        self.assertEqual(("d4", source), render("en", "d4", source))

    def test_changes_to_die_count_sides_or_language_are_visible(self):
        expected = render("ru", "Лечение", "2d8")
        for wrong in ("1к8", "2к6", "2d8", "2к8 "):
            self.assertNotEqual(expected, ("Лечение", wrong))


if __name__ == "__main__":
    unittest.main()
