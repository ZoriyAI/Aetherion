"""CPU text-contract tests, including optional real RUAccent 2.0.0 checks.

Run with -B; --real /absolute/accent-model enables real local inference.
No downloads, temporary directories, deletion, GPU, synthesis or service calls.
Model limitations are reported separately from adapter integrity. The real
probe prints retained authored examples only, never campaign/player material.
These tests do not establish voice quality or owner listening acceptance.
"""
import argparse
import logging
from pathlib import Path
import socket
import sys
import types
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import gm_prosody as gp

gp._LOG.addHandler(logging.NullHandler())
gp._LOG.propagate = False


def record(text, word="замок", out="з+амок", **changes):
    start = text.index(word)
    result = dict(start=start, end=start + len(word), word=word, out=out,
                  source="homograph", prob=0.99, cands=[out, "зам+ок"], probs=[0.99, 0.01])
    result.update(changes)
    return result


class FakeModel:
    def __init__(self, records):
        self.records = records
        self.inputs = []

    def analyze(self, text):
        self.inputs.append(text)
        return self.records(text) if callable(self.records) else self.records


class ContractTests(unittest.TestCase):
    def adapter(self, records):
        model = FakeModel(records)
        with patch.object(gp, "_load_model", return_value=model):
            adapter = gp.OfflineProsody("/retained/offline-model")
        return adapter

    def test_castle_and_lock_plus_position(self):
        for out, expected in (("з+амок", "за́мок"), ("зам+ок", "замо́к")):
            with self.subTest(out=out):
                self.assertEqual(self.adapter([record("замок", out=out, cands=[out, "other"])]).apply("замок"), expected)

    def test_exact_case_punctuation_and_whitespace(self):
        text = "— (ЗаМок),\t  замок!\n"
        recs = [record(text, "ЗаМок"), record(text)]
        self.assertEqual(self.adapter(recs).apply(text), "— (За́Мок),\t  за́мок!\n")

    def test_yo_homograph_pairs(self):
        for original, out, expected in (("все", "всё", "всё"), ("все", "все", "все"),
                                        ("осел", "ос+ёл", "осёл"), ("осел", "ос+ел", "осе́л"),
                                        ("берет", "бер+ёт", "берёт"), ("берет", "бер+ет", "бере́т")):
            with self.subTest(original=original, out=out):
                r = record(original, original, out, cands=[out, "other"])
                self.assertEqual(self.adapter([r]).apply(original), expected)

    def test_existing_yo_and_accents_are_preserved(self):
        text = "замо́к осёл берёт Ёлка"
        recs = [record(text, "осёл", "+осел"), record(text, "берёт", "б+ерет")]
        a = self.adapter(recs)
        self.assertEqual(a.apply(text), text)
        self.assertEqual(a._model.inputs[0][:6], " " * 6)

    def test_source_plus_is_an_operator_and_is_preserved(self):
        a = self.adapter([])
        text = "В шкатулке лежит меч+щит; з+амок + ёлка ос+ёл"
        self.assertEqual(a.apply(text), text)
        self.assertNotIn("+амок", a._model.inputs[0])

    def test_caller_plus_is_never_interpreted_as_stress(self):
        for text in ("за+мок", "з++амок", "замок+", "з+а́мок"):
            with self.subTest(text=text):
                self.assertEqual(self.adapter([]).apply(text), text)

    def test_no_redundant_monosyllabic_model_stress(self):
        r = record("Все", "Все", "вс+е", cands=["вс+е", "вс+ё"])
        self.assertEqual(self.adapter([r]).apply("Все"), "Все")

    def test_protected_case_insensitive_names_and_phrases(self):
        for protected in (("замок",), {"ЗаМоК": "замо́к"}, ("великий замок",)):
            text = "Великий ЗАМОК"
            self.assertEqual(self.adapter([record(text, "ЗАМОК")]).apply(text, protected), text)

    def test_protected_boundaries_do_not_hide_different_words(self):
        self.assertEqual(self.adapter([record("замок")]).apply("замок", ("зам",)), "за́мок")

    def test_identifiers_mixed_scripts_hyphens_and_urls(self):
        for text in ("xзамок", "замок2", "_замок", "https://site/замок", "`замок`"):
            with self.subTest(text=text):
                self.assertEqual(self.adapter([record(text)]).apply(text), text)
        text = "дом-замок"
        self.assertEqual(self.adapter([record(text, text, "д+ом-замок")]).apply(text), text)

    def test_non_homograph_sources_never_add_stress(self):
        for source in ("small", "big", "dict", "morph", "case", "ngram", "frequent", "custom", "prep_shift", "verbatim"):
            with self.subTest(source=source):
                self.assertEqual(self.adapter([record("замок", source=source)]).apply("замок"), "замок")

    def test_low_or_invalid_probabilities_and_candidate_mismatch(self):
        changes = [{"prob": p} for p in (None, True, -1, 0.89, 1.1, float("nan"), float("inf"), "0.99")]
        changes += [dict(probs=[0.3, 0.7]), dict(probs=[0.99, 0.9]), dict(probs=[float("nan"), 0.01]),
                    dict(probs=None), dict(cands=[]), dict(cands=["з+амок", "з+амок"]),
                    dict(cands=[[], "з+амок"]), dict(out="зам+ок")]
        for changed in changes:
            with self.subTest(changed=changed):
                self.assertEqual(self.adapter([record("замок", **changed)]).apply("замок"), "замок")

    def test_threshold_boundary(self):
        self.assertEqual(self.adapter([record("замок", prob=0.9, probs=[0.9, 0.1])]).apply("замок"), "за́мок")

    def test_malicious_rewrites_marks_and_markup_are_rejected(self):
        for out in ("дворец", "замок молчит", "<speak>замок</speak>", "зaмок", "замок!", "замок\n",
                    "з+ам+ок", "за+мок", "замок+", "за́мок", "замок\u200b", "замок/замок", "замок—", "замёк"):
            with self.subTest(out=out):
                r = record("замок", out=out, cands=[out, "other"])
                self.assertEqual(self.adapter([r]).apply("замок"), "замок")

    def test_yo_conflicting_stress_is_rejected(self):
        r = record("берет", "берет", "б+ерёт", cands=["б+ерёт", "other"])
        self.assertEqual(self.adapter([r]).apply("берет"), "берет")

    def test_invalid_offsets_word_identity_and_fragments_refuse_atomically(self):
        for changes in (dict(start=-1), dict(end=99), dict(start=True), dict(end=2.0),
                        dict(word="дворец"), dict(start=1), dict(start=0, end=3, word="зам")):
            with self.subTest(changes=changes), self.assertRaises(gp.ProsodyError):
                self.adapter([dict(record("замок"), **changes)]).apply("замок")

    def test_duplicate_reversed_and_overlapping_records_refuse(self):
        text = "замок замок"
        first = record(text)
        second = record(text, start=6, end=11)
        for records in ([first, first], [second, first], [first, dict(first, start=2)]):
            with self.subTest(records=records), self.assertRaises(gp.ProsodyError):
                self.adapter(records).apply(text)

    def test_wrong_record_collection_refuses(self):
        for records in (None, {}, [None]):
            with self.subTest(records=records), self.assertRaises(gp.ProsodyError):
                self.adapter(records).apply("замок")

    def test_inference_failure_has_safe_log_and_can_retry(self):
        a = self.adapter([])
        with patch.object(a._model, "analyze", side_effect=RuntimeError("private text must not leak")):
            with self.assertLogs("gm_prosody", level="ERROR") as logged, self.assertRaisesRegex(gp.ProsodyError, "prosody_inference_failed"):
                a.apply("замок")
        self.assertNotIn("private", " ".join(logged.output))
        self.assertEqual(a.apply("замок"), "замок")

    def test_invalid_input_and_protected_values(self):
        for text, protected in ((None, ()), ("", "замок"), ("", [None]), ("", [""]), ("", None)):
            with self.subTest(text=text, protected=protected), self.assertRaises(gp.ProsodyError):
                self.adapter([]).apply(text, protected)

    def test_empty_and_non_russian_text_need_no_inference(self):
        for text in ("", "42 + 2!", "Hello world"):
            a = self.adapter(lambda _: self.fail("unexpected inference"))
            self.assertEqual(a.apply(text), text)

    def test_missing_assets_and_relative_root_refuse_before_import(self):
        with patch.object(gp.Path, "is_file", return_value=False):
            for root in ("relative", "/retained/missing", None):
                with self.subTest(root=root), self.assertRaises(gp.ProsodyError):
                    gp.OfflineProsody(root)

    def test_local_resolver_overrides_download_and_load_contract(self):
        class FakePipeline:
            def __init__(self, **kwargs):
                self.configuration = kwargs
                self.root = self._resolve(None, kwargs["workdir"], kwargs["tier"], kwargs["use_dictionary"])

            @staticmethod
            def _resolve(*args, **kwargs):
                raise AssertionError("inherited downloader resolver invoked")

        package = types.ModuleType("ruaccent")
        package.__version__ = "2.0.0"
        engine = types.ModuleType("ruaccent.v2.pipeline")
        engine.Pipeline = FakePipeline
        with patch.dict(sys.modules, {"ruaccent": package, "ruaccent.v2.pipeline": engine}), patch.object(gp.Path, "is_file", return_value=True):
            model = gp.OfflineProsody("/retained/offline-model")._model
            self.assertEqual(model.root, Path("/retained/offline-model"))
            self.assertEqual(model.configuration, dict(tier="small", threads=1, workdir="/retained/offline-model",
                                                       use_dictionary=False, conservative=0.0, prep_shifts=False))

    def test_unreadable_assets_refuse_with_safe_code(self):
        with patch.object(gp.Path, "is_file", side_effect=PermissionError("private path")):
            with self.assertRaisesRegex(gp.ProsodyError, "prosody_local_assets_unreadable"):
                gp.OfflineProsody("/retained/offline-model")

    def test_wrong_version_or_broken_local_model_refuses_with_safe_code(self):
        package = types.ModuleType("ruaccent")
        package.__version__ = "new-unsupported-version"
        engine = types.ModuleType("ruaccent.v2.pipeline")

        class BrokenPipeline:
            def __init__(self, **kwargs):
                raise ValueError("private model path and text must not leak")

        engine.Pipeline = BrokenPipeline
        with patch.dict(sys.modules, {"ruaccent": package, "ruaccent.v2.pipeline": engine}), patch.object(gp.Path, "is_file", return_value=True):
            with self.assertRaisesRegex(gp.ProsodyError, "prosody_unsupported_ruaccent_version"):
                gp.OfflineProsody("/retained/offline-model")
            package.__version__ = "2.0.0"
            with self.assertLogs("gm_prosody", level="ERROR") as logged, self.assertRaisesRegex(gp.ProsodyError, "prosody_local_model_load_failed"):
                gp.OfflineProsody("/retained/offline-model")
            self.assertNotIn("private", " ".join(logged.output))


def real_probe(workdir):
    """Deny socket access and downloader while executing the installed CPU model."""
    from ruaccent.v2 import hub
    examples = (
        ("Перед вами древний замок на холме.", "за́мок"),
        ("Страж вставил ключ в замок на двери.", "замо́к"),
        ("Все путники собрались у ворот.", "Все"),
        ("Все закончилось, и наступила тишина.", "Всё"),
        ("Серый осел громко закричал.", "осёл"),
        ("Он осел на землю от усталости.", "осе́л"),
        ("Страж берет ключ со стола.", "берёт"),
        ("На нем был красный берет.", "бере́т"),
        ("Он берет.", "берёт"),
        ("Он осел.", "осе́л"),
    )
    with patch.object(socket.socket, "connect", side_effect=AssertionError("network forbidden")), patch.object(
            socket, "create_connection", side_effect=AssertionError("network forbidden")), patch.object(
            hub, "download", side_effect=AssertionError("download forbidden")) as downloader:
        model = gp.OfflineProsody(workdir)
        print("REAL_MODEL CPU threads=1 RUAccent=2.0.0; confidence is not semantic correctness")
        mismatches = 0
        for source, expected in examples:
            output = model.apply(source)
            matched = expected in gp._WORD.findall(output)
            mismatches += not matched
            print(f"{'MATCH' if matched else 'MODEL_LIMIT'} {source!r} -> {output!r}; expected reading {expected!r}")
            assert "+" not in output
            assert output.replace("\u0301", "").replace("ё", "е").replace("Ё", "Е") == source
        explicit = "Замок замо́к осёл берёт Ёлка;  все."
        assert model.apply(explicit, ("Замок", "все")) == explicit
        operators = "В шкатулке лежит меч+щит."
        assert model.apply(operators).replace("\u0301", "") == operators
        # Each real asset is independently required; missing files never
        # reach a downloader. Mocks preserve every actual model file.
        actual_is_file = gp.Path.is_file
        for asset in gp._ASSETS:
            missing = Path(workdir) / asset
            with patch.object(gp.Path, "is_file", lambda p: False if p == missing else actual_is_file(p)):
                try:
                    gp.OfflineProsody(workdir)
                except gp.ProsodyError as exc:
                    assert str(exc) == "prosody_local_assets_missing"
                else:
                    raise AssertionError("missing asset accepted")
        assert downloader.call_count == 0
        print(f"REAL_INTEGRITY_PASS examples={len(examples)} semantic_mismatches={mismatches} missing_asset_checks={len(gp._ASSETS)} downloader_calls=0; audio/listening untested")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--real", metavar="ABSOLUTE_MODEL_DIRECTORY")
    args, unittest_args = parser.parse_known_args()
    result = unittest.main(argv=[sys.argv[0], *unittest_args], exit=False).result
    if not result.wasSuccessful():
        sys.exit(1)
    if args.real:
        real_probe(args.real)
