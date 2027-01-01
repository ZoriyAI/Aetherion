"""Offline contract tests; no model, network, filesystem writes or audio calls.

Listening is still required for Qwen's treatment of ё, combining acute accents,
homographs, unfamiliar names, number case and cross-chunk intonation.
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from gm_russian import prepare_russian, russian_phrases


class RussianPreparationTests(unittest.TestCase):
    def test_safe_yo_words_and_case(self):
        self.assertEqual(prepare_russian("Еще ЕЕ Ежик идет вперед."), "Ещё ЕЁ Ёжик идёт вперёд.")

    def test_ambiguous_yo_and_stress_are_not_guessed(self):
        text = "Все осел берет узнает передохнет замок мука атлас небо, Пелена и Ремир."
        self.assertEqual(prepare_russian(text), text)

    def test_explicit_yo_and_accent_dictionary(self):
        self.assertEqual(prepare_russian("Все видят замок.", {"все": "всё", "замок": "за́мок"}),
                         "Всё видят за́мок.")

    def test_other_homograph_stress_is_explicit(self):
        self.assertEqual(prepare_russian("замок", {"замок": "замо́к"}), "замо́к")

    def test_existing_accents_win(self):
        self.assertEqual(prepare_russian("замо́к ёлка", {"замок": "за́мок"}), "замо́к ёлка")

    def test_dictionary_preserves_source_case(self):
        self.assertEqual(prepare_russian("Замок ЗАМОК заМок", {"замок": "за́мок"}),
                         "За́мок ЗА́МОК за́Мок")

    def test_dictionary_matches_complete_words_only(self):
        text = "замок замков замок2 суперзамок дом-замок xзамок _замок"
        self.assertEqual(prepare_russian(text, {"замок": "за́мок"}),
                         "за́мок замков замок2 суперзамок дом-замок xзамок _замок")

    def test_dictionary_can_override_automatic_yo(self):
        self.assertEqual(prepare_russian("Еще", {"еще": "ещё"}), "Ещё")

    def test_unsafe_dictionary_rewrites_are_rejected(self):
        for marked in ("дворец", "замок молчит", "<speak>замок</speak>", "+замок", "за+мок",
                       "зaмок", "замок!", "замок\n", "замок\u200b", "замок/замок"):
            with self.subTest(marked=marked), self.assertRaises(ValueError):
                prepare_russian("замок", {"замок": marked})

    def test_invalid_accent_locations_are_rejected(self):
        for marked in ("́замок", "з́амок", "за́мо́к", "за́́мок"):
            with self.subTest(marked=marked), self.assertRaises(ValueError):
                prepare_russian("замок", {"замок": marked})

    def test_conflicting_yo_and_stress_rejected(self):
        with self.assertRaises(ValueError):
            prepare_russian("елочка", {"елочка": "ёло́чка"})

    def test_yo_cannot_be_removed_by_dictionary(self):
        with self.assertRaises(ValueError):
            prepare_russian("ёлка", {"ёлка": "елка"})

    def test_dictionary_types_and_keys_are_validated_even_for_empty_text(self):
        for values in ([], "словарь", {1: "один"}, {"замок": 1}, {"": ""},
                       {"два слова": "два слова"}, {"a": "а"}, {"я" * 65: "я" * 65}):
            with self.subTest(values=values), self.assertRaises(ValueError):
                prepare_russian("", values)

    def test_casefold_duplicate_dictionary_keys_rejected(self):
        with self.assertRaises(ValueError):
            prepare_russian("замок", {"замок": "за́мок", "Замок": "замо́к"})

    def test_basic_dice(self):
        self.assertEqual(prepare_russian("Бросьте d20 и 2d6+3."),
                         "Бросьте один кубик на двадцать граней и два кубика на шесть граней плюс три.")

    def test_dice_spellings_modifiers_and_punctuation(self):
        cases = {
            "(Д4)": "(один кубик на четыре грани)",
            "3к8 - 2": "три кубика на восемь граней минус два",
            "11D10+0": "одиннадцать кубиков на десять граней плюс ноль",
            "21d12−4": "двадцать один кубик на двенадцать граней минус четыре",
            "d100": "один кубик на сто граней",
        }
        for source, expected in cases.items():
            with self.subTest(source=source):
                self.assertEqual(prepare_russian(source), expected)

    def test_dice_is_not_partially_parsed(self):
        for source in ("d20kh1", "2d6+3+4", "ad20", "d20b", "x_2d6", "0d6", "01d6",
                       "2d6+", "d6 + foo", "2d6/3", "2d7", "d20.5"):
            with self.subTest(source=source):
                self.assertEqual(prepare_russian(source), source)

    def test_extended_spaced_expressions_are_not_partially_normalized(self):
        for source in ("2d6 + 3 + 4", "d20 + 2d4", "2 + 3", "1 – 4", "- 3", "2 / 3"):
            with self.subTest(source=source):
                self.assertEqual(prepare_russian(source), source)

    def test_cardinal_numbers(self):
        cases = {"0": "ноль", "19": "девятнадцать", "21": "двадцать один",
                 "40": "сорок", "105": "сто пять", "500": "пятьсот", "1000": "одна тысяча",
                 "2011": "две тысячи одиннадцать", "21021": "двадцать одна тысяча двадцать один",
                 "999999": "девятьсот девяносто девять тысяч девятьсот девяносто девять",
                 "-3": "минус три", "−12": "минус двенадцать"}
        for source, expected in cases.items():
            with self.subTest(source=source):
                self.assertEqual(prepare_russian(source), expected)

    def test_small_explicit_feminine_unit_list(self):
        self.assertEqual(prepare_russian("2 монеты, 21 ячейка, 12 минут и 1 секунда."),
                         "две монеты, двадцать одна ячейка, двенадцать минут и одна секунда.")

    def test_identifiers_dates_decimals_ordinals_ranges_and_math_stay_whole(self):
        for source in ("007", "1000000", "3.14", "3,14", "01.02.2027", "2027-01-01", "12:30",
                       "1–4", "1-4", "1-й", "2/3", "L5", "ID_12", "ключ-15", "2+3", "+5",
                       "1e6", "v2.0.1"):
            with self.subTest(source=source):
                self.assertEqual(prepare_russian(source), source)

    def test_abbreviations_are_complete_and_case_sensitive(self):
        self.assertEqual(prepare_russian("HP 12, AC 15, DC 10, NPC, XP."),
                         "очки здоровья двенадцать, класс защиты пятнадцать, сложность десять, неигровой персонаж, опыт.")
        self.assertEqual(prepare_russian("ОЗ КД СЛ НПС hp XPC ACME"),
                         "очки здоровья класс доспеха сложность неигровой персонаж hp XPC ACME")
        self.assertEqual(prepare_russian("NPC-12 AC-20 ОЗ-30"), "NPC-12 AC-20 ОЗ-30")

    def test_basic_russian_abbreviations(self):
        self.assertEqual(prepare_russian("Далее, т.е. потом, и т. д. и т.п."),
                         "Далее, то есть потом, и так далее и тому подобное")

    def test_punctuation_is_preserved_and_never_named(self):
        text = "«Тихо…» — сказал он: «Да? Нет!»"
        self.assertEqual(prepare_russian(text), text)

    def test_urls_emails_and_inline_code_are_opaque(self):
        text = "https://example.test/еще/20?d20=2 pilot20@example.test `еще d20 20 HP`"
        self.assertEqual(prepare_russian(text), text)

    def test_whitespace_and_unicode_composition(self):
        self.assertEqual(prepare_russian(" \tЕще\r\n  шаг. "), "Ещё шаг.")
        self.assertEqual(prepare_russian("е\u0308лка и\u0306"), "ёлка й")

    def test_non_string_input_rejected(self):
        for text in (None, 2, [], b"text"):
            with self.subTest(text=text), self.assertRaises(TypeError):
                prepare_russian(text)

    def test_controls_and_speech_markup_rejected(self):
        for text in ("текст\x00", "текст\u202e", "текст\u200b", "<speak>текст</speak>",
                     '<break time="1s"/>'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                prepare_russian(text)

    def test_preparation_is_idempotent(self):
        text = prepare_russian("Еще d20, 2 монеты, HP 12 и замок.", {"замок": "за́мок"})
        self.assertEqual(prepare_russian(text), text)


class RussianPhraseTests(unittest.TestCase):
    def test_empty_text(self):
        self.assertEqual(russian_phrases(" \n\t"), [])

    def test_sentence_pause_with_closing_quotes(self):
        self.assertEqual(russian_phrases("Он сказал: «Да!» Потом ушел."),
                         ["Он сказал: «Да!»", "Потом ушёл."])

    def test_long_text_preserves_all_words_and_punctuation(self):
        text = "Тихий берег, движение воды и дальний свет. " * 18
        for limit in (18, 40, 110):
            with self.subTest(limit=limit):
                phrases = russian_phrases(text, limit)
                self.assertTrue(all(0 < len(phrase) <= limit for phrase in phrases))
                self.assertEqual(" ".join(phrases), prepare_russian(text))
                self.assertTrue(all(any(char.isalnum() for char in phrase) for phrase in phrases))

    def test_clause_boundary_is_a_pause(self):
        self.assertEqual(russian_phrases("Пять шагов, затем поверните к реке", 22),
                         ["Пять шагов,", "затем поверните к реке"])

    def test_limit_applies_after_number_expansion(self):
        phrases = russian_phrases("2d6+3", 23)
        self.assertEqual(" ".join(phrases), prepare_russian("2d6+3"))
        self.assertTrue(all(len(phrase) <= 23 for phrase in phrases))

    def test_stress_is_never_split(self):
        text = "за́мок и замо́к"
        self.assertEqual(russian_phrases(text, 8), ["за́мок и", "замо́к"])

    def test_overlong_tokens_are_rejected(self):
        for source in ("я" * 111, "а́" * 56, "https://example.test/" + "x" * 111):
            with self.subTest(source=source), self.assertRaisesRegex(ValueError, "token_exceeds"):
                russian_phrases(source)

    def test_tiny_limit_does_not_loop_or_truncate(self):
        self.assertEqual(russian_phrases("я я", 1), ["я", "я"])
        with self.assertRaisesRegex(ValueError, "token_exceeds"):
            russian_phrases("два", 1)

    def test_invalid_limits(self):
        for limit in (0, -1, True, 10.5, "10", None):
            with self.subTest(limit=limit), self.assertRaises(ValueError):
                russian_phrases("текст", limit)

    def test_punctuation_only_text_is_explicit_refusal(self):
        with self.assertRaisesRegex(ValueError, "no_words"):
            russian_phrases("… — ?")

    def test_standalone_punctuation_attaches_without_loss(self):
        for source in ("Тихо. — Потом шаг.", "— Тихо. —", "? Слово"):
            with self.subTest(source=source):
                phrases = russian_phrases(source, 18)
                self.assertEqual(" ".join(phrases), prepare_russian(source))
                self.assertTrue(all(any(char.isalnum() for char in phrase) for phrase in phrases))


if __name__ == "__main__":
    unittest.main()
