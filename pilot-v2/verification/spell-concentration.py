"""Read-only comparison of SRD 5.2.1 spell headers, reviewed export and the SQLite snapshot."""

import argparse
import csv
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[2]
PDF_SHA256 = "8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87"
HEADER = re.compile(r"^(?:Level ([1-9]) [A-Z][a-z]+ |[A-Z][a-z]+ Cantrip )")


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def from_pdf(pdf):
    require(hashlib.sha256(pdf.read_bytes()).hexdigest() == PDF_SHA256, "Expected SRD CC 5.2.1 EN")
    text = subprocess.check_output(
        ["pdftotext", "-raw", "-f", "107", "-l", "178", str(pdf.resolve()), "-"],
        encoding="utf-8",
    )
    lines = [(page, line.strip()) for page, chunk in enumerate(text.split("\f"), 107)
             for line in chunk.splitlines() if line.strip() and not line.startswith("System Reference Document")]
    starts = [i for i, (_, line) in enumerate(lines) if HEADER.match(line)]
    require(len(starts) == 339, "Check PDF layout or pdftotext version")
    result = {}
    for i, stop in zip(starts, starts[1:] + [len(lines)]):
        page, title = lines[i - 1]
        title = title.replace("’", "'")
        level = int(HEADER.match(lines[i][1]).group(1) or 0)
        section = [line for _, line in lines[i:stop]]
        durations = [line for line in section if line.startswith("Duration:")]
        casting = [line for line in section if line.startswith("Casting Time:")]
        require(len(durations) == len(casting) == 1 and title not in result, title)
        result[title] = (page, level, "Ritual" in casting[0], "Concentration" in durations[0])
    return result


def compare(pdf):
    reference = from_pdf(pdf)
    export = ROOT / "docs/srd-review/entities.spell.jsonl"
    data = [json.loads(line) for line in export.read_text(encoding="utf-8").splitlines()]
    db = (ROOT / "pilot-v2/data/catalog-v2.sqlite").as_uri()
    with sqlite3.connect(db + "?mode=ro&immutable=1", uri=True) as connection:
        rows = connection.execute(
            "SELECT entity_id, name_en, level, ritual, concentration FROM mech_spells "
            "JOIN catalog_entities USING(entity_id) WHERE catalog_entities.admission = 'accepted'"
        ).fetchall()
    records = {key: (name, level, bool(ritual), bool(focus)) for key, name, level, ritual, focus in rows}
    require(len(data) == len(rows) == len(records) == len(reference), "row count")
    require({d["entityKey"] for d in data} == records.keys(), "IDs")
    require({d["nameEn"] for d in data} == reference.keys(), "titles")
    for d in data:
        name, key = d["nameEn"], d["entityKey"]
        page, level, ritual, focus = reference[name]
        fields = d["mechanics"]
        expected = (level, ritual, focus)
        actual = (fields["level"], fields["ritual"], fields["concentration"])
        require(d["admission"]["status"] == "accepted" and expected == actual, "JSONL " + key)
        require(records[key] == (name, *expected), "SQLite " + key)
        yield key, name, page, level, int(ritual), int(focus)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("srd_pdf", type=Path)
    args = parser.parse_args()
    verified = list(compare(args.srd_pdf))
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(("id", "name_en", "srd521_pdf_page", "level", "ritual", "base_duration_concentration"))
    writer.writerows(verified)
    print(f"Verified {len(verified)} headers, {sum(v[5] for v in verified)} with concentration, "
          f"{sum(v[4] for v in verified)} with ritual", file=sys.stderr)
