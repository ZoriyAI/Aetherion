"""Extract only labeled SRD 5.2.1 facts from the pinned public PDF. No network at build or play time."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import unicodedata

REVIEW = Path(__file__).resolve().parents[2] / "docs/srd-review"
FILENAME = "srd521-mechanics.jsonl"
PDF_SHA = "8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87"
PDF_URL = "https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf"
RANGE = re.compile(r"(?:[1-9][0-9]* (?:feet|miles?)|Self|Touch|Sight|Special|Unlimited)")
FLIGHT = re.compile(r"\bFly (\d+) ft\.( \(hover\))?(?=,|$)")


def check(ok, error):
    if not ok:
        raise ValueError(error)


def normalized(name):
    return re.sub("[^a-z0-9]", "", unicodedata.normalize("NFKC", name).lower())


def source_rows(review):
    for domain in ("spell", "monster"):
        path = review / f"entities.{domain}.jsonl"
        for row in map(json.loads, path.read_text(encoding="utf-8").splitlines()):
            if domain == "spell" or row["mechanics"]["speeds"].get("fly") is not None:
                yield row


def page_lines(pdf):
    check(hashlib.sha256(pdf.read_bytes()).hexdigest() == PDF_SHA, "Unexpected SRD PDF digest")
    raw = subprocess.check_output(["pdftotext", "-raw", "-enc", "UTF-8", str(pdf.resolve()), "-"])
    return [(page, text.strip()) for page, part in enumerate(raw.decode().split("\f"), 1)
            for text in part.splitlines() if text.strip() and "System Reference Document 5.2.1" not in text]


def extract(pdf, review):
    names, facts = {}, {}
    for row in source_rows(review):
        index = row["domain"], normalized(row["nameEn"])
        check(index not in names, f"Ambiguous source label {index}")
        names[index] = row
    lines = page_lines(pdf)
    for i, (page, line) in enumerate(lines):
        option = None
        if line.startswith("Range: "):
            domain, field = "spell", "range"
            header = [j for j in range(i - 5, i - 2) if ("spell", normalized(lines[j][1])) in names
                      and (lines[j + 1][1].startswith("Level ") or "Cantrip" in lines[j + 1][1])
                      and "Casting Time:" in " ".join(s for _, s in lines[j + 1:i])]
            check(len(header) == 1, f"Missing or ambiguous spell block p.{page} {line}")
            title = lines[header[0]][1]
            value = line.removeprefix("Range: ").strip()
            check(RANGE.fullmatch(value), f"Unsupported spell range p.{page}: {value}")
        elif line.startswith("Speed ") and "Fly " in line and i >= 4:
            domain, field = "monster", "speeds.hover"
            title = lines[i - 4][1]
            if (domain, normalized(title)) not in names:
                continue  # e.g. a summoned spirit outside the imported monster list
            check(lines[i - 1][1].startswith("HP ") and lines[i - 2][1].startswith("AC ")
                  and lines[i + 1][1].startswith("MOD SAVE"), f"Unrecognized speed block p.{page}")
            conditional = re.fullmatch(r"Speed \d+ ft\., Climb or Fly (\d+) ft\. \(GM’s choice\)", line)
            if conditional:
                option = "climb_or_fly"
                line = line.removesuffix(" (GM’s choice)")
            flight = FLIGHT.search(line)
            check(flight and line.count("Fly ") == 1, f"Ambiguous flight p.{page}")
            value = bool(flight[2])
        else:
            continue
        row = names[domain, normalized(title)]
        key = row["entityKey"]
        check(key not in facts, f"Repeated source block {key}")
        if domain == "monster":
            check(row["mechanics"]["speeds"]["fly"] == int(flight[1]), f"Fly speed conflict {key}")
        facts[key] = dict(entityKey=key, field=field, value=value, page=page,
                          sourceRow=row["content_sha256"], pdfSha256=PDF_SHA)
        if option:
            facts[key]["movementChoice"] = option
    check(len(facts) == len(names) == 447, "Incomplete SRD projection")
    return "".join(json.dumps(facts[key], sort_keys=True, separators=(",", ":")) + "\n" for key in sorted(facts)).encode()


def load_facts(review, expected_hash):
    encoded = (review / FILENAME).read_bytes()
    check(hashlib.sha256(encoded).hexdigest() == expected_hash, "SRD field supplement hash mismatch")
    required = {r["entityKey"]: r for r in source_rows(review)}
    facts = {}
    for f in map(json.loads, encoded.decode().splitlines()):
        key = f["entityKey"]
        check(key in required and key not in facts, f"Unexpected or duplicate SRD fact {key}")
        r = required[key]
        check(f["sourceRow"] == r["content_sha256"] and f["pdfSha256"] == PDF_SHA, f"SRD provenance mismatch {key}")
        check(type(f["page"]) is int and 1 <= f["page"] <= 364, f"Invalid PDF page for {key}")
        if r["domain"] == "spell":
            check(f["field"] == "range" and type(f["value"]) is str and RANGE.fullmatch(f["value"]),
                  f"Invalid SRD range {key}")
        else:
            check(f["field"] == "speeds.hover" and type(f["value"]) is bool, f"Invalid hover {key}")
        if "movementChoice" in f:
            check(f["field"] == "speeds.hover" and f["movementChoice"] == "climb_or_fly" and not f["value"],
                  f"Invalid movement choice {key}")
        facts[key] = f
    check(facts.keys() == required.keys() and len(facts) == 447, "Incomplete SRD keys")
    return facts


def effective_mechanics(row, fact):
    base = row["mechanics"]
    if not fact:
        return base
    if fact["field"] == "range":
        check("range" not in base, "Source already supplies range")
        return {**base, "range": fact["value"]}
    check("hover" not in base["speeds"], "Source already supplies hover")
    speeds = {**base["speeds"], "hover": fact["value"]}
    if "movementChoice" in fact:
        speeds["movementChoice"] = fact["movementChoice"]
    return {**base, "speeds": speeds}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf", type=Path, required=True, help=PDF_URL)
    parser.add_argument("--output", type=Path, help="New file only. Omit to compare with the shipped supplement.")
    args = parser.parse_args()
    result = extract(args.pdf, REVIEW)
    if args.output:
        with args.output.open("xb") as target:
            target.write(result)
    else:
        check(result == (REVIEW / FILENAME).read_bytes(), "SRD extraction differs from published facts")
    print(Counter(row["field"] for row in map(json.loads, result.splitlines())), hashlib.sha256(result).hexdigest())
