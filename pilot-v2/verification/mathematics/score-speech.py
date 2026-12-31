"""Compare the same synthetic, single-scene RU recordings against an isolated loopback worker.

Use campaign-spoken-table output, even if dictation stopped before closure. The only hints
are the public names visible throughout the scene. This program never posts a game command.
"""
import argparse
import json
import runpy
import statistics
import time
from pathlib import Path

from torchaudio.functional import edit_distance

VERIFY = Path(__file__).resolve().parents[1]
REVIEW = runpy.run_path(str(VERIFY / "campaign-spoken-review.py"))
SPEECH = runpy.run_path(str(VERIFY / "check-speech-names.py"))


def differences(expected, transcript):
    actual = REVIEW["tokens"](transcript)
    return dict(errors=edit_distance(expected, actual), exact=expected == actual,
                critical=REVIEW["critical"](expected) != REVIEW["critical"](actual))


def recordings(root):
    seen = set()
    for line in (root / "review.jsonl").read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        if "recording" not in row:
            continue
        rev, take = row["microphoneRevision"], row["recording"]
        if type(rev) is not int or rev < 0 or type(take) is not int or not 1 <= take <= 6 or (rev, take) in seen:
            raise ValueError("Invalid or duplicate synthetic recording")
        seen.add((rev, take))
        suffix = "" if take == 1 else f"-try{take}"
        clip = root / f"mic-{rev}{suffix}.wav"
        if clip.is_symlink() or not clip.is_file() or not 44 < clip.stat().st_size <= 8 * 1024 * 1024:
            raise ValueError("A synthetic recording is missing or invalid")
        yield row, clip.read_bytes()


def measure(root, port, cast):
    headers = [SPEECH["encoded"](cast)] if cast else []
    scores = []
    for row, wav in recordings(root):
        start = time.monotonic()
        result = SPEECH["post"](port, "stt", wav, headers)
        elapsed = time.monotonic() - start
        expected = REVIEW["tokens"](row["intended"])
        if not expected:
            raise ValueError("Empty synthetic reference")
        scores.append(dict(revision=row["microphoneRevision"], take=row["recording"], words=len(expected),
                           baseline=differences(expected, row["recognized"]),
                           candidate=differences(expected, result["text"]), seconds=elapsed))
    if not scores:
        raise ValueError("No synthetic speech recordings")
    return scores


def summarize(rows, column):
    total = sum(row["words"] for row in rows)
    errors = sum(row[column]["errors"] for row in rows)
    return dict(words=total, errors=errors, wer=errors / total,
                exact=sum(row[column]["exact"] for row in rows),
                changedCriticalTokens=sum(row[column]["critical"] for row in rows))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("synthetic_run", type=Path)
    parser.add_argument("port", type=int)
    parser.add_argument("--public-cast", type=Path, help="JSON array of visible names, identical on all supplied turns")
    args = parser.parse_args()
    if not __debug__ or not 1024 <= args.port <= 65535:
        parser.error("Require assertions and a dedicated unprivileged loopback worker")
    cast = json.loads(args.public_cast.read_text(encoding="utf-8")) if args.public_cast else []
    if not isinstance(cast, list) or len(cast) > 8 or any(not isinstance(n, str) or not n.strip() for n in cast):
        parser.error("Expected at most eight public names")
    rows = measure(args.synthetic_run, args.port, cast)
    times = sorted(r["seconds"] for r in rows)
    print(json.dumps(dict(scope="SYNTHETIC_REPLAY", recordings=len(rows), baseline=summarize(rows, "baseline"),
                          candidate=summarize(rows, "candidate"), medianSeconds=statistics.median(times),
                          p95Seconds=times[(95 * len(times) - 1) // 100],
                          lostExact=sum(r["baseline"]["exact"] and not r["candidate"]["exact"] for r in rows),
                          rows=rows), indent=2))


if __name__ == "__main__":
    main()
