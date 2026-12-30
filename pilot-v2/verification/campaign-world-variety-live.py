#!/usr/bin/env python3
"""Three independent live worlds, identical inputs, exact fresh-JVM persistence.

python3 -B verification/campaign-world-variety-live.py DIST NEW_OUTPUT
Requires AETHERION_AI_PORT and AETHERION_AI_MODEL. Uses the existing loopback
Architect and opening-roster Table; never edits or rerolls a generated world.
Automated lexical differences are evidence for review, not human acceptance of
semantic quality. All fictional saves and proof receipts remain in NEW_OUTPUT.
"""
import hashlib
import json
import os
import re
import runpy
import sqlite3
import subprocess
import sys
import uuid
from contextlib import closing
from itertools import combinations
from pathlib import Path

Table = runpy.run_path(str(Path(__file__).with_name("campaign-opening-roster-live.py")))["Table"]
PREMISE = (
    "Наш оригинальный мир — мирный город каналов и подвесных садов. "
    "Двое героев впервые приезжают сюда вместе. Развей этот замысел: придумай "
    "конкретное место первой встречи, местных жителей с собственными желаниями "
    "и несколько необязательных возможностей для героев. Каналы и подвесные сады "
    "остаются важной частью города. Имена жителей, их занятия, причины происходящего "
    "и начальная ситуация пока не определены. Никакого обязательного боя или поручения."
)
HEROES = [dict(seat="p1", character="Ари", basis="BARD", skin=None),
          dict(seat="p2", character="Рун", basis="WIZARD", skin=None)]
WORLD_FIELDS = ("place", "person", "need", "opening", "central", "side")
UUID = re.compile(r"\b[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\b", re.I)
WORDS = re.compile(r"[^\W\d_]+", re.UNICODE)
STOP = set("и в во на у с со к ко по за из от до для о об а но что это как не ни или который которая чтобы здесь там сегодня свой свои себя он она они его ее их мы вы ты я под над между при уже еще только теперь где когда the a an of to in and is are".split())


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def persisted(table):
    """Read only the authoritative save and event count; no model or write."""
    with closing(sqlite3.connect((table.save / "campaign.sqlite").as_uri() + "?mode=ro", uri=True)) as db:
        assert db.execute("pragma integrity_check").fetchall() == [("ok",)], "SQLite integrity failure"
        assert not db.execute("pragma foreign_key_check").fetchall(), "SQLite foreign-key failure"
        rows = db.execute("select payload from campaign_saves").fetchall()
        assert len(rows) == 1, "Expected exactly one campaign save"
        return json.loads(rows[0][0]), db.execute("select count(*) from campaign_event_trail").fetchone()[0]


def facts(view):
    world = view["world"]
    assert all(isinstance(world.get(k), str) and world[k].strip() for k in WORLD_FIELDS), "Incomplete world facts"
    people = view["people"]
    assert people and all(isinstance(p.get(k), str) and p[k].strip()
                          for p in people for k in ("person", "need")), "Incomplete named resident motives"
    return dict(world={k: world[k] for k in WORLD_FIELDS},
                people=[{k: p[k] for k in ("person", "need", "role") if k in p} for p in people])


def tokens(text, names):
    """Remove identities and supplied names before comparing substantive words."""
    text = UUID.sub(" ", text.casefold().replace("ё", "е"))
    for name in sorted(names, key=len, reverse=True):
        text = re.sub(r"(?<!\w)" + re.escape(name.casefold().replace("ё", "е")) + r"(?!\w)", " ", text)
    return {w for w in WORDS.findall(text) if len(w) > 2 and w not in STOP}


def dimensions(value):
    world, people = value["world"], value["people"]
    return dict(place=world["place"],
                motives=" ".join(p["need"] for p in people),
                hooks=world["central"] + " " + world["side"],
                opening=world["opening"])


def compare(left, right):
    """Conservative reproducible lexical screen; keep actual prose for review."""
    names = [p["person"] for value in (left, right) for p in value["people"]]
    names += [h["character"] for h in HEROES]
    result = {}
    for key, text in dimensions(left).items():
        a, b = tokens(text, names), tokens(dimensions(right)[key], names)
        similarity = len(a & b) / len(a | b) if a | b else 1.0
        # A different UUID, reordered list, or renamed NPC cannot satisfy this.
        minimum = 2 if key == "place" else 4
        result[key] = dict(distinct=bool(a and b and len(a ^ b) >= minimum and similarity < 0.85),
                           jaccard=round(similarity, 3), onlyLeft=sorted(a - b), onlyRight=sorted(b - a))
    a = {p["person"].strip().casefold() for p in left["people"]}
    b = {p["person"].strip().casefold() for p in right["people"]}
    result["namedNPCs"] = dict(distinct=a != b, left=sorted(a), right=sorted(b))
    return result


def exercise(table):
    command = dict(verb="CREATE", operation=uuid.uuid4().hex, expected=0, seat="p1",
                   input=dict(starter="p1", heroes=HEROES, premise=PREMISE))
    response, calls = table.call(command)
    assert response["view"]["phase"] == "DRAFT", "CREATE did not return DRAFT"
    assert response["view"]["revision"] == 1, "CREATE revision differs from one"
    assert response["view"]["company"]["premise"] == PREMISE, "Original premise changed"
    architect = [c for c in calls if "role=ARCHITECT " in c]
    assert len(architect) >= 2, "Missing live extraction or full Architect draft calls"
    assert all("completed=true" in c for c in architect), "Architect call did not complete"
    initial = facts(response["view"])
    saved, events = persisted(table)
    assert events == 1, "CREATE must save one event"
    # Every call below starts a separate process through the existing Table.
    for label, request in (("receipt replay", command), ("fresh READ", {}), ("second fresh READ", {})):
        read, metrics = table.call(request)
        assert not metrics, label + " called the model"
        assert read == response, label + " changed the full public response"
        assert facts(read["view"]) == initial, label + " changed generated world facts"
        assert persisted(table) == (saved, events), label + " changed authoritative saved state/events"
    text = " ".join(dimensions(initial).values()).casefold().replace("ё", "е")
    anchors = dict(canals=bool(re.search(r"\bканал\w*", text)),
                   suspendedGardens=bool(re.search(r"\bподвес\w*", text) and re.search(r"\bсад\w*", text)))
    assert all(anchors.values()), "Generated facts lost canals/suspended gardens anchor: " + str(anchors)
    return dict(status="PASS", facts=initial, anchors=anchors, architectCalls=architect,
                savedPayloadSha256=digest(saved), publicResponseSha256=digest(response),
                events=events, freshReads=2, exactReplay=True, noModelOnRead=True)


def main(home, root):
    assert (home / "bin/server-app").is_file(), "Distribution launcher missing"
    assert os.environ.get("AETHERION_AI_MODEL", "").strip(), "Set explicit local AETHERION_AI_MODEL"
    assert 1 <= int(os.environ["AETHERION_AI_PORT"]) <= 65535, "Set explicit loopback AI port"
    root.mkdir(mode=0o700)  # Refuse to reuse any prior output directory.
    report = dict(status="IN_PROGRESS", scope="ISOLATED_PACKAGED_JVM_LIVE_ARCHITECT",
                  provider="CONFIGURED_LOOPBACK", model=os.environ["AETHERION_AI_MODEL"],
                  premise=PREMISE, heroes=HEROES, inputsSha256=digest(dict(premise=PREMISE, heroes=HEROES)),
                  campaigns=[], comparisons=[], failures=[],
                  acceptance="AUTOMATED_LEXICAL_AND_PERSISTENCE_ONLY; substantive prose requires review; no browser/human acceptance")
    def save():
        (root / "proof.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    save()
    for number in range(1, 4):
        table = Table(home, root, f"campaign-{number}")
        try:
            row = exercise(table)
        except (AssertionError, subprocess.SubprocessError, KeyError, ValueError, TypeError, sqlite3.Error, OSError) as error:
            # CalledProcessError can embed raw provider output; preserve only a safe reason.
            reason = str(error) if isinstance(error, (AssertionError, KeyError)) else type(error).__name__
            row = dict(status="FAIL", reason=reason)
            report["failures"].append(f"campaign-{number}: {reason}")
        row["campaign"] = number
        report["campaigns"].append(row)
        save()
        print(f"campaign-{number}: {row['status']}", flush=True)
    if all(row["status"] == "PASS" for row in report["campaigns"]):
        for a, b in combinations(report["campaigns"], 2):
            checks = compare(a["facts"], b["facts"])
            report["comparisons"].append(dict(left=a["campaign"], right=b["campaign"], dimensions=checks))
            for dimension in ("place", "motives", "hooks", "namedNPCs"):
                if not checks[dimension]["distinct"]:
                    report["failures"].append(f"campaign-{a['campaign']}/campaign-{b['campaign']}: insufficient {dimension} variety")
    report["status"] = "FAIL" if report["failures"] else "PASS"
    save()
    print(json.dumps(dict(status=report["status"], failures=report["failures"], proof=str(root / "proof.json")), ensure_ascii=False))
    return int(report["status"] != "PASS")


if __name__ == "__main__":
    if len(sys.argv) != 3 or not __debug__:
        raise SystemExit(__doc__)
    raise SystemExit(main(*(Path(arg).resolve() for arg in sys.argv[1:])))
