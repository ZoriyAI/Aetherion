"""Read-only audit of a CLOSED two-seat synthetic spoken game. Run with its output directory."""
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path


def validate(rows, words, entries):
    """Match each spoken signature to its own microphone revision, seat and committed input."""
    last = max(i for i, row in enumerate(entries) if "decision" in row)
    proposal = entries[last]
    assert proposal["decision"]["choice"] == "PROPOSE"
    assert len(words) == 2 and {w["seat"] for w in words} == {"p1", "p2"}
    a, b = (w["seat"] for w in words)
    assert proposal["seat"] == a and entries[-1]["finaleVoice"]["parts"] > 0
    assert len(rows) == 4
    assert [(seat, verb) for _, seat, verb, _, _ in rows] == [
        (a, "FINALE"), (a, "FINALE"), (b, "REVEAL"), (b, "FINALE")]
    assert rows[0][3] == {"decision": "PROPOSE"} and rows[2][3] == {}
    for i, (revision, _, _, _, paths) in enumerate(rows, start=1):
        assert revision == proposal["revision"] + i
        # A signer's first-person words cannot transfer items, consume resources or rewrite the scene.
        assert paths and all(p and (p[0] == "finale" or (len(p) > 1 and p[0] == "base" and
                             p[1] in ("active", "answer", "lastDigest", "phase", "receipts"))) for p in paths)
    confirmations = [r for r in entries[last+1:] if "confirmation" in r]
    assert len(confirmations) == 2
    expected = []
    for index, vote, word in zip((1, 3), confirmations, words, strict=True):
        rev, seat, _, request, _ = rows[index]
        assert vote["confirmation"] == request["decision"] == "SIGN"
        assert vote["revision"] == rev and vote["seat"] == word["seat"] == seat
        assert vote["words"] == word["text"] == request.get("words", "")
        if word["text"]:
            expected.append((rev-1, seat, word["text"]))
    heard = [(r["microphoneRevision"], r["seat"], r["recognized"]) for r in entries[last+1:]
             if r.get("purpose") == "SIGN" and "recording" in r and r["review"] in ("ACCEPT", "EXACT")]
    assert heard == expected


def audit(folder):
    if not __debug__:
        raise RuntimeError("Assertions required")
    database = (folder / "campaign.sqlite").resolve(strict=True)
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as db:
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        (payload,) = db.execute("SELECT payload FROM campaign_saves").fetchall()
        finale = json.loads(payload[0])["finale"]
        assert finale["stage"] == "CLOSED" and finale["starter"] == finale["words"][0]["seat"]
        records = db.execute("""SELECT e.revision, t.seat, t.verb, e.input, e.delta
            FROM campaign_events e JOIN campaign_event_trail t
            ON e.revision=t.revision AND e.operation=t.operation ORDER BY e.revision DESC LIMIT 4""").fetchall()
    rows = [(rev, seat, verb, json.loads(raw), [x["path"] for x in json.loads(delta)["edits"]])
            for rev, seat, verb, raw, delta in reversed(records)]
    entries = [json.loads(s) for s in (folder / "review.jsonl").read_text().splitlines()]
    validate(rows, finale["words"], entries)


if __name__ == "__main__":
    audit(Path(sys.argv[1]))
    print("PASS two personal signatures, transcript provenance and no mechanical changes")
