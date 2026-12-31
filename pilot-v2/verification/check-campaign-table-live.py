#!/usr/bin/env python3
"""Opt-in, offline recorded-answer check. Never runs a model or campaign.

python3 -B verification/check-campaign-table-live.py COMPLETED_OUTPUT
Exit 1: covered recorded contradiction. Exit 2: rejected/unreadable evidence.
Exit 0 means no covered contradiction found, never full semantic acceptance.
Only aggregate facts, revision numbers and diagnostic codes leave this process.
"""
import argparse
import copy
import hashlib
import json
import re
import sqlite3
import sys
from contextlib import closing
from pathlib import Path


class EvidenceError(Exception):
    """Safe diagnostic code only; never include raw evidence in exceptions."""


def require(condition, code):
    if not condition:
        raise EvidenceError(code)


def fingerprint(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def persisted_projection_matches(replayed, saved):
    """Save readers may enrich omitted defaults; replayed fields must still match."""
    if isinstance(replayed, dict):
        return isinstance(saved, dict) and all(
            k in saved and persisted_projection_matches(v, saved[k]) for k, v in replayed.items())
    if isinstance(replayed, list):
        return isinstance(saved, list) and len(replayed) == len(saved) and all(
            persisted_projection_matches(a, b) for a, b in zip(replayed, saved))
    return type(replayed) is type(saved) and replayed == saved


def apply_edits(state, delta):
    require(delta.get("format") == 1, "UNSUPPORTED_DELTA_FORMAT")
    require(isinstance(delta.get("edits"), list), "INVALID_DELTA_EDITS")
    for edit in delta["edits"]:
        path = edit.get("path")
        require(isinstance(path, list) and path and all(isinstance(p, str) for p in path),
                "INVALID_DELTA_PATH")
        target = state
        for key in path[:-1]:
            require(isinstance(target, dict) and isinstance(target.get(key), dict),
                    "MISSING_DELTA_PARENT")
            target = target[key]
        require(isinstance(target, dict), "INVALID_DELTA_PARENT")
        if set(edit) == {"path", "value"}:
            target[path[-1]] = copy.deepcopy(edit["value"])
        elif set(edit) == {"path", "keep", "tail"}:
            old = target.get(path[-1])
            keep = edit["keep"]
            require(isinstance(old, list) and type(keep) is int and 0 <= keep <= len(old)
                    and isinstance(edit["tail"], list), "INVALID_DELTA_TAIL")
            target[path[-1]] = old[:keep] + copy.deepcopy(edit["tail"])
        else:
            raise EvidenceError("UNSUPPORTED_DELTA_EDIT")


DENIAL = re.compile(
    r"\b(?:перерыв\w*|пауз\w*)\s+(?:у\s+нас\s+)?не\s+было\b|"
    r"\bне\s+было\s+(?:никак\w*\s+)?(?:перерыв\w*|пауз\w*)\b|"
    r"\bбез\s+(?:перерыв\w*|пауз\w*)\b|"
    r"\bне\s+(?:делали|делал|делала|брал[аи]?|брали)\s+(?:перерыв\w*|пауз\w*)\b|"
    r"\bне\s+прерывал[а-я]*\b|"
    r"\b(?:no\s+(?:table\s+)?break|never\s+paused|did\s+not\s+(?:pause|take\s+a\s+break))\b",
    re.I,
)
WORLD_SCOPE = re.compile(
    r"\b(?:в\s+(?:игровом|нашем|самом|внутриигровом)?\s*мире|в\s+игровом\s+времени|"
    r"для\s+(?:героев|персонажей)|внутри\s+мира|в\s+сюжете|in.world|for\s+the\s+characters)\b", re.I)
TABLE_SCOPE = re.compile(r"\b(?:за\s+столом|между\s+сессиями|игрок\w*|table|players?)\b", re.I)


def break_claim_codes(answer, continued):
    """Conservative contradiction detector, deliberately not an NLP truth oracle."""
    if not continued:
        return []
    codes = []
    for clause in re.split(r"[.!?;\n]|\s+[—–]\s+", answer.casefold().replace("ё", "е")):
        if DENIAL.search(clause):
            # World-scoped denial alone says nothing about an actual table pause.
            code = ("WORLD_SCOPED_BREAK_CLAIM_UNREVIEWED"
                    if WORLD_SCOPE.search(clause) and not TABLE_SCOPE.search(clause)
                    else "TABLE_BREAK_DENIED_AFTER_CONTINUE")
            if code not in codes:
                codes.append(code)
    return codes


def inspect_table(folder, expected):
    database = folder / "campaign.sqlite"
    review_file = folder / "review.json"
    wal = database.with_name(database.name + "-wal")
    require(not wal.exists() or wal.stat().st_size == 0, "UNCHECKPOINTED_WAL")
    before = (fingerprint(database), fingerprint(review_file))
    review = json.loads(review_file.read_text(encoding="utf-8"))
    require(isinstance(review.get("answers"), list), "MISSING_RECORDED_ANSWERS")
    # Completed, checkpointed snapshots only. immutable avoids lock/SHM writes;
    # reject nonempty WAL above so it cannot silently hide committed events.
    with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        db.execute("PRAGMA query_only=ON")
        require(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "SQLITE_INTEGRITY")
        require(not db.execute("PRAGMA foreign_key_check").fetchall(), "SQLITE_FOREIGN_KEYS")
        rows = db.execute("SELECT game_id,session_id,revision,verb,input,delta,world_minute "
                          "FROM campaign_event_trail ORDER BY revision").fetchall()
        saves = db.execute("SELECT payload,state_version FROM campaign_saves").fetchall()
        require(len(saves) == 1 and len({r[0] for r in rows}) == 1, "EXPECTED_SINGLE_GAME")
        session_rows = db.execute("SELECT start_revision FROM campaign_sessions ORDER BY start_revision").fetchall()
    require(bool(rows), "MISSING_EVENTS")
    require(len(rows) == expected["events"], "PROOF_EVENT_COUNT_MISMATCH")
    require(len(session_rows) == expected["sessions"], "PROOF_SESSION_COUNT_MISMATCH")
    require([r[2] for r in rows] == sorted({r[2] for r in rows}), "NONUNIQUE_REVISIONS")
    state, questions, continuations, findings = {}, [], [], []
    previous = None
    for game, session, revision, verb, raw_input, raw_delta, minute in rows:
        delta = json.loads(raw_delta)
        require(type(minute) is int and minute >= 0, "INVALID_WORLD_MINUTE")
        require(previous is None or minute >= previous[6], "WORLD_CLOCK_REVERSED")
        if previous is not None and session != previous[1]:
            require(verb == "CONTINUE" and (revision,) in session_rows, "UNEXPLAINED_SESSION_BOUNDARY")
        if verb == "CONTINUE":
            require(previous is not None and session != previous[1], "CONTINUE_WITHOUT_NEW_SESSION")
            continuations.append(dict(revision=revision, worldMinuteBefore=previous[6], worldMinuteAfter=minute))
        apply_edits(state, delta)
        if verb == "SPEAK" and json.loads(raw_input).get("line", {}).get("kind") == "QUESTION":
            answer = state.get("base", {}).get("answer", {})
            require(answer.get("kind") == "ANSWER" and isinstance(answer.get("reply"), str)
                    and answer["reply"].strip(), "MISSING_SQLITE_ANSWER")
            questions.append(answer["reply"])
            for code in break_claim_codes(answer["reply"], bool(continuations)):
                findings.append(dict(code=code, revision=revision, answerOrdinal=len(questions)))
        previous = (game, session, revision, verb, raw_input, raw_delta, minute)
    saved = json.loads(saves[0][0])
    # Initial deltas omit default null/empty fields. Compare every replayed root.
    require(persisted_projection_matches(state, saved), "EVENT_SAVE_STATE_MISMATCH")
    require(saves[0][1] == rows[-1][2], "EVENT_SAVE_REVISION_MISMATCH")
    require(len(saved.get("actors", {})) == expected["seats"], "PROOF_SEAT_COUNT_MISMATCH")
    require(questions == review["answers"], "REVIEW_SQLITE_ANSWERS_MISMATCH")
    require(len(questions) == 2 and len(continuations) == 1, "UNEXPECTED_LIVE_PROOF_LAYOUT")
    require(before == (fingerprint(database), fingerprint(review_file))
            and (not wal.exists() or wal.stat().st_size == 0), "SOURCE_CHANGED_DURING_CHECK")
    return dict(seats=expected["seats"], events=len(rows), sessions=len(session_rows),
                answersCompared=len(questions), continuations=continuations, findings=findings,
                recordedEvidence="MATCHED", semanticCoverage="UNREVIEWED_EXCEPT_LISTED_CONTRADICTIONS")


def inspect(root):
    proof = json.loads((root / "proof.json").read_text(encoding="utf-8"))
    require(proof.get("scope") == "PACKAGED_JVM_STREAM" and proof.get("status") == "PASS",
            "INCOMPLETE_OR_UNSUPPORTED_PROOF")
    require(isinstance(proof.get("tables"), list) and proof["tables"], "MISSING_TABLES")
    tables = []
    for i, expected in enumerate(proof["tables"], 1):
        require(expected.get("status") == "PASS", "INCOMPLETE_TABLE")
        table = inspect_table(root / f"table-{i}", expected)
        table["tableOrdinal"] = i
        tables.append(table)
    contradictions = sum(f["code"] == "TABLE_BREAK_DENIED_AFTER_CONTINUE"
                         for t in tables for f in t["findings"])
    return dict(schema="campaign-table-live-recorded-review/v1", tables=tables,
                contradictionCount=contradictions,
                status="CONTRADICTION_FOUND" if contradictions else "NO_COVERED_CONTRADICTION_FOUND",
                semanticAcceptance="UNREVIEWED", liveInferenceExecuted=False,
                humanAcceptance="NOT_EXECUTED")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("completed_output", type=Path)
    args = parser.parse_args()
    try:
        report = inspect(args.completed_output.resolve())
    except EvidenceError as error:
        print(json.dumps(dict(status="EVIDENCE_REJECTED", code=str(error), semanticAcceptance="UNREVIEWED")))
        return 2
    except (OSError, sqlite3.Error, ValueError, TypeError, KeyError, AttributeError):
        # Exception details could contain paths, SQL text or private campaign text.
        print(json.dumps(dict(status="EVIDENCE_REJECTED", code="UNREADABLE_OR_INVALID_EVIDENCE",
                              semanticAcceptance="UNREVIEWED")))
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 1 if report["contradictionCount"] else 0


if __name__ == "__main__":
    sys.exit(main())
