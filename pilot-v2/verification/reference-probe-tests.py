"""Offline negative checks for the manual public metadata probe."""
import contextlib
import copy
import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch
import urllib.error


spec = importlib.util.spec_from_file_location("reference_probe", Path(__file__).with_name("reference-probe.py"))
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


def source_document():
    return {"key": "srd-2024", "name": "System Reference Document 5.2",
            "gamesystem": {"key": "5e-2024"},
            "permalink": "https://dnd.wizards.com/resources/systems-reference-document"}


class ReferenceProbeTest(unittest.TestCase):
    def test_default_never_starts_network_or_worker(self):
        output = io.StringIO()
        with patch.object(probe, "bounded_fetch", side_effect=AssertionError("network")), \
                patch.object(probe.urllib.request, "build_opener", side_effect=AssertionError("network")), \
                contextlib.redirect_stdout(output):
            self.assertEqual(probe.main([]), 0)
        self.assertEqual(json.loads(output.getvalue())["status"], "DISABLED")

    def test_mixed_documents_rejected_even_when_filter_url_is_2024(self):
        wrong = source_document()
        wrong["key"] = "srd-2014"
        payload = {"count": 2, "results": [{"document": source_document()}, {"document": wrong}]}
        with self.assertRaisesRegex(probe.Reject, "unexpected_document"):
            probe.metadata("open5e-sample", json.dumps(payload).encode())

    def test_missing_document_is_not_an_empty_valid_sample(self):
        for rows in ([], [{}], [{"document": None}]):
            with self.subTest(rows=rows), self.assertRaises(probe.Reject):
                probe.open5e_metadata("open5e-sample", {"count": len(rows), "results": rows})

    def test_document_license_must_be_exact_and_present(self):
        for licenses in (None, [], [{"key": "ogl"}], [{"key": "cc-by-40"}, {"key": "orc"}]):
            value = dict(source_document(), author="Wizards of the Coast", licenses=licenses)
            with self.subTest(licenses=licenses), self.assertRaises(probe.Reject):
                probe.open5e_metadata("open5e-document", value)

    def test_5_2_stays_5_2_and_nested_license_absence_is_explicit(self):
        payload = {"count": 331, "results": [{"document": source_document()}]}
        result = probe.open5e_metadata("open5e-sample", payload)
        self.assertEqual(result["sample_documents"][0]["declared_srd"], "5.2")
        self.assertEqual(result["nested_license_fields"], [False])
        self.assertEqual(result["coverage"], "FIRST_PAGE_SAMPLE_ONLY")

    def test_2024_paths_do_not_invent_an_edition_or_license(self):
        result = probe.metadata("5e-bits-api", b'{"spells":"/api/2024/spells"}')
        self.assertIsNone(result["declared_srd"])
        self.assertIsNone(result["declared_license"])
        with self.assertRaises(probe.Reject):
            probe.metadata("5e-bits-api", b'{"spells":"/api/2014/spells"}')

    def test_2014_docs_and_navigation_labels_cannot_confirm_2024(self):
        body = b'<nav>2024 SRD 5.2</nav><main>Version: 2014</main>'
        with self.assertRaisesRegex(probe.Reject, "unverified_docs_edition"):
            probe.metadata("5e-bits-docs", body)

    def test_no_arbitrary_urls_or_redirects(self):
        with patch.object(probe.urllib.request, "build_opener") as opener:
            with self.assertRaises(probe.Reject):
                probe.fetch("https://localhost/")
            opener.assert_not_called()
        handler = probe.NoRedirect()
        self.assertIsNone(handler.redirect_request(None, None, 302, "Found", {}, "https://localhost/"))
        error = urllib.error.HTTPError(probe.URLS["5e-bits-api"], 302, "Found", {}, None)
        with patch.object(probe.urllib.request, "build_opener") as opener:
            opener.return_value.open.side_effect = error
            result = probe.fetch("5e-bits-api")
        self.assertEqual(result["status"], "INACCESSIBLE")
        self.assertEqual(result["reason"], "redirect_refused")

    def test_oversized_response_rejected(self):
        with patch.object(probe.urllib.request, "build_opener") as opener:
            response = opener.return_value.open.return_value.__enter__.return_value
            response.status = 200
            response.geturl.return_value = probe.URLS["5e-bits-api"]
            response.read.return_value = b"x" * (probe.MAX_BYTES + 1)
            result = probe.fetch("5e-bits-api")
            response.read.assert_called_once_with(probe.MAX_BYTES + 1)
        self.assertEqual(result["status"], "REJECTED")
        self.assertEqual(result["reason"], "response_too_large")

    def test_deadline_stops_worker_and_reports_missing_evidence(self):
        with patch.object(probe.multiprocessing, "get_context") as context:
            reader, writer = context.return_value.Pipe.return_value = (unittest.mock.Mock(), unittest.mock.Mock())
            reader.poll.return_value = False
            process = context.return_value.Process.return_value
            process.is_alive.return_value = True
            result = probe.bounded_fetch("5e-bits-api")
            reader.poll.assert_called_once_with(probe.REQUEST_SECONDS)
            reader.recv.assert_not_called()
            process.terminate.assert_called_once_with()
            process.join.assert_called_once_with()
        self.assertEqual(result["reason"], "deadline_exceeded")
        self.assertEqual(result["status"], "INACCESSIBLE")

    def test_inaccessible_provider_yields_incomplete_hold(self):
        with patch.object(probe, "bounded_fetch", return_value={"status": "INACCESSIBLE"}), \
                contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(probe.main(["--network"]), 2)
        self.assertEqual(json.loads(output.getvalue())["status"], "HOLD_INCOMPLETE_EVIDENCE")

    def test_network_observations_never_become_game_or_5_2_1_acceptance(self):
        observed = {"status": "OBSERVED", "metadata": {"declared_srd": "5.2"}}
        with patch.object(probe, "bounded_fetch", return_value=copy.deepcopy(observed)) as fetch, \
                contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(probe.main(["--network"]), 1)
        report = json.loads(output.getvalue())
        self.assertEqual(fetch.call_count, len(probe.URLS))
        self.assertEqual(report["srd_5_2_1_conformance"], "UNVERIFIED")
        self.assertEqual(report["complete_attribution"], "UNVERIFIED")
        self.assertFalse(report["rule_text_imported"])


if __name__ == "__main__":
    unittest.main()
