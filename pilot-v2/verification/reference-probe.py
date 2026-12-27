#!/usr/bin/env python3
"""Manual public metadata check; no catalog, campaign, credentials or rule imports.

python3 -B verification/reference-probe.py           # offline, zero requests
python3 -B verification/reference-probe.py --network # six fixed, bounded GETs
Exit 0: disabled; 1: metadata-only HOLD; 2: rejected/inaccessible evidence.
Neither a 2024 URL nor provider metadata establishes SRD 5.2.1 conformance.
"""
import argparse
from datetime import datetime, timezone
import hashlib
from html.parser import HTMLParser
import json
import multiprocessing
import re
import urllib.error
import urllib.request


URLS = {
    "5e-bits-api": "https://www.dnd5eapi.co/api/2024",
    "5e-bits-docs": "https://docs.dnd5eapi.co/2024/introduction",
    "5e-bits-license": "https://docs.dnd5eapi.co/2024/faq",
    "open5e-document": "https://api.open5e.com/v2/documents/srd-2024/",
    "open5e-license": "https://api.open5e.com/v2/licenses/cc-by-40/?fields=key,name",
    "open5e-sample": "https://api.open5e.com/v2/creatures/"
    "?document__key__in=srd-2024&fields=document&limit=2",
}
MAX_BYTES = 65536
SOCKET_SECONDS = 5
REQUEST_SECONDS = 12


class Reject(ValueError):
    """Unexpected or insufficient provider metadata; never silently accept it."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class MainText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inside = False
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == "main":
            self.inside = True

    def handle_endtag(self, tag):
        if tag == "main":
            self.inside = False

    def handle_data(self, data):
        if self.inside:
            self.parts.append(data)


def required(value, expected, reason):
    if value != expected:
        raise Reject(reason)


def field(data, name):
    value = data.get(name)
    if not isinstance(value, str) or not value.strip() or len(value) > 200:
        raise Reject("missing_or_invalid_" + name)
    return value


def document(data):
    required(data.get("key"), "srd-2024", "unexpected_document")
    game = data.get("gamesystem")
    if not isinstance(game, dict):
        raise Reject("missing_gamesystem")
    required(game.get("key"), "5e-2024", "unexpected_gamesystem")
    name = field(data, "name")
    match = re.fullmatch(r"System Reference Document (5\.2(?:\.\d+)?)", name)
    if not match:
        raise Reject("unverified_document_edition")
    return {"document_key": "srd-2024", "declared_srd": match[1],
            "gamesystem_key": "5e-2024", "source_url": field(data, "permalink")}


def open5e_metadata(kind, data):
    if kind == "open5e-license":
        required(data.get("key"), "cc-by-40", "unexpected_license")
        required(data.get("name"), "Creative Commons Attribution 4.0", "unknown_license_name")
        return {"license_key": "cc-by-40", "declared_license": "CC-BY-4.0"}
    if kind == "open5e-document":
        result = document(data)
        licenses = data.get("licenses")
        if not isinstance(licenses, list) or not all(isinstance(x, dict) for x in licenses):
            raise Reject("missing_licenses")
        required([x.get("key") for x in licenses], ["cc-by-40"], "unexpected_licenses")
        return dict(result, license_keys=["cc-by-40"], author=field(data, "author"))
    rows = data.get("results")
    if not isinstance(rows, list) or not 1 <= len(rows) <= 2:
        raise Reject("invalid_sample_size")
    if type(data.get("count")) is not int or data["count"] < len(rows):
        raise Reject("invalid_count")
    docs = []
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("document"), dict):
            raise Reject("missing_row_document")
        docs.append(document(row["document"]))
    return {"sample_documents": docs, "sample_size": len(rows), "total_count": data["count"],
            "nested_license_fields": ["licenses" in row["document"] for row in rows],
            "coverage": "FIRST_PAGE_SAMPLE_ONLY"}


def metadata(kind, body):
    if kind.startswith("5e-bits-") and kind != "5e-bits-api":
        parser = MainText()
        parser.feed(body.decode("utf-8"))
        text = " ".join(" ".join(parser.parts).split())
        if kind == "5e-bits-docs":
            match = re.search(r"These docs cover the 2024 ruleset \(SRD (5\.2(?:\.\d+)?)\)", text)
            if not match:
                raise Reject("unverified_docs_edition")
            return {"declared_ruleset": "2024", "declared_srd": match[1]}
        if not re.search(r"SRD 5\.2 is released under the Creative Commons Attribution 4\.0", text):
            raise Reject("unverified_docs_license")
        return {"declared_srd": "5.2", "declared_license": "CC-BY-4.0",
                "evidence_level": "PROVIDER_DOCUMENTATION_ONLY"}
    data = json.loads(body)
    if not isinstance(data, dict):
        raise Reject("invalid_json_object")
    if kind == "5e-bits-api":
        if not data or not all(isinstance(v, str) and v.startswith("/api/2024/") for v in data.values()):
            raise Reject("unexpected_api_namespace")
        return {"endpoint_count": len(data), "namespace": "/api/2024/",
                "declared_srd": None, "declared_license": None,
                "evidence_level": "NAMESPACE_ONLY"}
    return open5e_metadata(kind, data)


def fetch(kind):
    if kind not in URLS:
        raise Reject("non_fixed_request")
    url = URLS[kind]
    result = {"request": kind, "url": url}
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    request = urllib.request.Request(url, method="GET", headers={
        "User-Agent": "Aetherion-reference-metadata-probe/1", "Accept": "application/json,text/html"})
    try:
        with opener.open(request, timeout=SOCKET_SECONDS) as response:
            required(response.geturl(), url, "unexpected_response_url")
            required(response.status, 200, "unexpected_http_status")
            body = response.read(MAX_BYTES + 1)
            if len(body) > MAX_BYTES:
                raise Reject("response_too_large")
            result.update(http_status=200, response_bytes=len(body),
                          sha256=hashlib.sha256(body).hexdigest(), metadata=metadata(kind, body),
                          status="OBSERVED")
    except urllib.error.HTTPError as error:
        result.update(status="INACCESSIBLE", http_status=error.code,
                      reason="redirect_refused" if 300 <= error.code < 400 else "http_error")
        error.close()
    except (OSError, urllib.error.URLError) as error:
        result.update(status="INACCESSIBLE", reason=type(error).__name__)
    except (ValueError, TypeError, KeyError) as error:
        result.update(status="REJECTED", reason=str(error) if isinstance(error, Reject) else type(error).__name__)
    return result


def worker(kind, channel):
    try:
        channel.send(fetch(kind))
    finally:
        channel.close()


def bounded_fetch(kind):
    if kind not in URLS:
        raise Reject("non_fixed_request")
    context = multiprocessing.get_context("spawn")
    reader, writer = context.Pipe(duplex=False)
    process = context.Process(target=worker, args=(kind, writer), daemon=True)
    process.start()
    writer.close()
    result = {"request": kind, "url": URLS[kind], "status": "INACCESSIBLE", "reason": "deadline_exceeded"}
    try:
        if reader.poll(REQUEST_SECONDS):
            result = reader.recv()
    except EOFError:
        result["reason"] = "worker_exited_without_evidence"
    finally:
        reader.close()
        if process.is_alive():
            process.terminate()
        process.join()
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--network", action="store_true", help="opt in to six fixed public metadata GETs")
    args = parser.parse_args(argv)
    report = {"schema": "aetherion-reference-probe/v1", "network_enabled": args.network,
              "status": "DISABLED", "observations": [], "rule_text_imported": False,
              "srd_5_2_1_conformance": "UNVERIFIED", "complete_attribution": "UNVERIFIED"}
    if args.network:
        report["observed_at"] = datetime.now(timezone.utc).isoformat()
        report["observations"] = [bounded_fetch(kind) for kind in URLS]
        report["status"] = "HOLD_METADATA_ONLY"
        if any(row["status"] != "OBSERVED" for row in report["observations"]):
            report["status"] = "HOLD_INCOMPLETE_EVIDENCE"
    print(json.dumps(report, indent=2))
    return {"DISABLED": 0, "HOLD_METADATA_ONLY": 1, "HOLD_INCOMPLETE_EVIDENCE": 2}[report["status"]]


if __name__ == "__main__":
    raise SystemExit(main())
