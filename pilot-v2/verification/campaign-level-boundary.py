#!/usr/bin/env python3
"""Run python3 -B campaign-level-boundary.py [--expect-old-cap] DIST NEW_OUTPUT.

Default: twelve classes, 1-4 seats, independent 1->2->3 milestones, locked 4,
CLI restarts/receipt retries, exact event replay and read-only SQLite integrity.
--expect-old-cap retains the original L2-cap probe as initial RED evidence for L3.
Synthetic worlds/provider/controllers only; no live AI, browser, phone or human acceptance.
Never edit saved characters, replace dice or delete retained evidence.
"""
import copy
import hashlib
import io
import json
import traceback
import os
import runpy
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

growth = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))
write, stored = growth["write"], growth["stored"]


def measure_old_cap(home, folder, env, model, classes):
    model.calls, model.public, model.review_windows = [], [], []
    model.reviews, model.resting, model.failures = 1, False, []
    p = growth["setup"](home, folder, env, model, classes)
    try:
        growth["scene"](p)
        p.step("GROWTH", decision="REVIEW")
        for seat in p.classes:
            p.seat(seat)
            old = p.view["runtime"]
            p.step("GROWTH", decision="FIXED")
            earned = growth["growth"](p, "EARNED", 2)
            for field in ("currentHp", "maxHp"):
                assert p.view["runtime"][field] == old[field] + earned["gain"]
            assert p.view["runtime"]["availableHitDice"] == old["availableHitDice"] + [earned["die"]]
        p.checkpoint()
        attempts = []
        for seat, basis in p.classes.items():
            p.seat(seat)
            growth["scene"](p, "Проверяю иной проход после отдыха и роста, сохраняя решения жителей.")
            growth["growth"](p, "EARNED", 2)
            for decision in ("REVIEW", "FIXED", "ROLL"):
                # reject checks HTTP 400, unchanged events and state, no extra model call, and a readback.
                p.reject("GROWTH", decision=decision)
                attempts.append(dict(seat=seat, basis=basis, decision=decision, status=400))
        p.step("CONTINUE")
        p.checkpoint()
        for seat in p.classes:
            p.seat(seat)
            growth["growth"](p, "EARNED", 2)
        events, _ = stored(folder)
        assert len({row[1] for row in events}) == 2 and [row[2:6] for row in events] == p.events
        with growth["database"](folder) as db:
            assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
            assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert not model.failures, model.failures
        row = dict(classes=classes, attempts=attempts, reached=2, firstBoundary="2->3",
                   continuation=True, restarts=p.restarts, events=len(events))
        write(folder / "proof.json", row)
        return row
    finally:
        p.restart()


SUBCLASSES = growth["SUBCLASSES"]


class Provider(growth["Provider"]):
    """Each selected public consequence can justify only one model verdict."""
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        if schema["name"] != "ADVANCEMENT":
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append("ADVANCEMENT")
        try:
            context = json.loads(request["messages"][1]["content"])
            assert set(context) == {"events"} and context["events"], context
            available = []
            for index, event in enumerate(context["events"], 1):
                assert set(event) == {"id", "reply", "development"} and event["id"] == index, event
                pair = (event["reply"], event["development"])
                assert pair in self.server.public, event
                if pair not in self.server.reviewed:
                    available.append((index, pair))
            assert available, "The model was asked to award the same public consequence twice"
            selected, pair = available[-1]
            self.server.reviewed.add(pair)
            self.server.review_windows.append(copy.deepcopy(context))
            self.server.reviews += 1
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(
                content=json.dumps(dict(event=selected))))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            self.send_response(500)
            body = b"Scripted distinct-consequence provider failed"
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def first_award(p):
    return {key: copy.deepcopy(value) for key, value in p.view["growth"].items() if key not in ("third", "level")}


def third(p, mode, level=2):
    g = p.view["growth"]
    assert g["mode"] == "EARNED" and g["level"] == level, g
    value = g.get("third")
    growth["third_projection"](value, p.classes[p.view["seat"]])
    assert value["mode"] == mode and value["subclass"] == SUBCLASSES[p.classes[p.view["seat"]]], value
    assert value["evidence"] is None or type(value["evidence"]) is str and value["evidence"], value
    if mode != "EARNED":
        assert value["face"] is None and value["gain"] is None, value
    if mode in ("CHOOSE", "EARNED"):
        assert value["evidence"], value
    return copy.deepcopy(value)


def level_two(p, index):
    result = growth["choose"](p, index)
    basis = p.classes[p.view["seat"]]
    # Make the immutable first award nontrivial before the later subclass award.
    if basis == "BARD":
        options = p.view["growth"]["expertiseOptions"]
        p.resume(p.step("GROWTH", decision="EXPERTISE", skills=options[:2]))
        assert p.view["growth"]["expertiseChosen"] == options[:2]
    elif basis == "WIZARD":
        skill = p.view["growth"]["scholarOptions"][0]
        p.resume(p.step("GROWTH", decision="SCHOLAR", skill=skill))
        assert p.view["growth"]["scholarChosen"] == skill
    result["revision"] = p.view["revision"]
    return result


def expected_slots(basis, previous, level=3):
    assert level in (2, 3)
    if basis in ("BARD", "CLERIC", "DRUID", "SORCERER", "WIZARD"):
        levels = ((1, 4, 0), (2, 2, 0)) if level == 3 else ((1, 3, 0),)
    elif basis in ("PALADIN", "RANGER"):
        levels = ((1, 3 if level == 3 else 2, 0),)
    elif basis == "WARLOCK":
        levels = ((2 if level == 3 else 1, 2, 2),)
    else:
        levels = ()
    return [dict(circle=circle, used=previous[0]["used"] if basis == "WARLOCK" and previous else
                 next((slot["used"] for slot in previous if slot["circle"] == circle), 0),
                 maximum=maximum, shortRestRecovery=recovery) for circle, maximum, recovery in levels]


def level_three(p, index, saved_first):
    seat, basis = p.view["seat"], p.classes[p.view["seat"]]
    choice = third(p, "CHOOSE")
    assert first_award(p) == saved_first
    before = copy.deepcopy(stored(p.folder)[1])
    calls = list(p.model.calls)
    die = growth["DICE"][basis]
    first_face = saved_first["face"]
    assert first_face is None or type(first_face) is int and 1 <= first_face <= die
    assert saved_first["gain"] == (die // 2 + 3 if first_face is None else max(1, first_face + 2))
    first_receipt = before["growth"]["gains"][seat]
    assert "third" not in first_receipt
    assert first_receipt["face"] == first_face and first_receipt["gain"] == saved_first["gain"]
    old = before["actors"][seat]
    assert old["maxHp"] == old["currentHp"] == die + 2 + saved_first["gain"]
    assert old["availableHitDice"] == [die, die]
    assert old["slots"] == expected_slots(basis, [], 2)
    foreign = "EVOKER" if basis != "WIZARD" else "BERSERKER"
    for payload in (dict(decision="FIXED"), dict(decision="FIXED", subclass=foreign),
                    dict(decision="ROLL", subclass=choice["subclass"], fightingStyle="DEFENSE"),
                    dict(decision="FIXED", subclass=choice["subclass"], gain=999),
                    dict(decision="FIXED", subclass=choice["subclass"], level=4)):
        p.reject("GROWTH", **payload)
    if len(p.classes) > 1:
        p.reject("GROWTH", seat=next(other for other in p.classes if other != seat),
                 decision="ROLL", subclass=choice["subclass"])
    stale = dict(p.command("GROWTH", decision="ROLL", subclass=choice["subclass"]), expected=p.view["revision"] - 1)
    p.call(stale, 409)
    assert stored(p.folder)[1] == before and p.model.calls == calls
    decision = "ROLL" if index % 2 else "FIXED"
    command = p.step("GROWTH", decision=decision, subclass=choice["subclass"])
    p.checkpoint(command)  # Actual CLI exit/restart, then exact receipt retry.
    earned = third(p, "EARNED", 3)
    assert first_award(p) == saved_first and earned["evidence"] == choice["evidence"]
    assert earned["evidence"] != saved_first["evidence"], "L3 reused the first milestone consequence"
    face = earned["face"]
    die = growth["DICE"][basis]
    assert face is None if decision == "FIXED" else type(face) is int and 1 <= face <= die
    ordinary_gain = die // 2 + 3 if face is None else max(1, face + 2)
    assert earned["gain"] == ordinary_gain + (3 if basis == "SORCERER" else 0), earned
    old, now = before["actors"][seat], stored(p.folder)[1]["actors"][seat]
    assert now["currentHp"] == old["currentHp"] + earned["gain"]
    assert now["maxHp"] == old["maxHp"] + earned["gain"]
    assert now["availableHitDice"] == old["availableHitDice"] + [die]
    assert len(now["availableHitDice"]) == 3
    assert now["slots"] == expected_slots(basis, old["slots"]), (basis, now["slots"])
    assert now["resources"] == growth["advanced_resources"](basis, old["resources"], 2)
    assert all(stored(p.folder)[1]["actors"][other] == actor for other, actor in before["actors"].items() if other != seat)
    assert p.view["minute"] == before["minute"] and p.model.calls == calls
    after_gains = copy.deepcopy(stored(p.folder)[1]["growth"]["gains"])
    assert after_gains[seat].pop("third") == {key: earned[key] for key in ("face", "gain", "subclass")}
    assert after_gains == before["growth"]["gains"], "L3 rewrote the first-award ledger"
    assert p.view["stats"]["hp"] == die + 2 + saved_first["gain"] + earned["gain"]
    # Current state rejection and stale revision conflict are independent of receipt replay.
    p.reject("GROWTH", decision=decision, subclass=choice["subclass"])
    p.call(dict(command, operation="f" + command["operation"][1:]), 409)
    p.resume()
    return dict(seat=seat, basis=basis, decision=decision, subclass=choice["subclass"], face=face,
                gain=earned["gain"], evidence=earned["evidence"], revision=p.view["revision"])


def handoff(p, seat):
    if p.view["seat"] == seat:
        p.checkpoint()
        return
    before = copy.deepcopy(stored(p.folder)[1])
    command = p.step("PASS", next=seat)
    assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat=seat)
    p.checkpoint(command)
    p.reject("GROWTH", decision="FIXED", subclass=SUBCLASSES[p.classes[seat]])
    p.resume(p.step("REVEAL"))
    after = stored(p.folder)[1]
    assert before["actors"] == after["actors"] and before["growth"] == after["growth"]
    assert before["minute"] == after["minute"]
    p.handoffs += 1


def measure(home, folder, env, model, classes):
    model.calls, model.public, model.review_windows = [], [], []
    model.reviews, model.resting, model.failures, model.reviewed = 0, False, [], set()
    p = growth["setup"](home, folder, env, model, classes)
    assert "rollGains" in p.view["growth"], "Current server must project the first award table"
    awards, thirds, preserved, attempts = [], [], {}, []
    try:
        growth["scene"](p)
        growth["growth"](p, "REVIEW")
        calls = len(model.calls)
        command = p.step("GROWTH", decision="REVIEW")
        p.checkpoint(command)
        assert model.calls[calls:] == ["ADVANCEMENT"] and model.reviews == 1
        growth["growth"](p, "CHOOSE")
        # Other heroes stay L1 while the active hero earns and reviews the later milestone.
        awards.append(level_two(p, 0))
        preserved["p1"] = first_award(p)
        third(p, "WAIT")
        p.reject("GROWTH", decision="REVIEW")
        growth["scene"](p, "Устраиваю новый безопасный выход после первого роста, сохраняя выбор жителей.")
        third(p, "REVIEW")
        assert all(seat == "p1" or seat not in stored(folder)[1]["growth"]["gains"] for seat in p.classes)
        before = growth["state"](p)
        calls = len(model.calls)
        command = p.step("GROWTH", decision="REVIEW")  # No subclass/style fields on review.
        p.checkpoint(command)
        assert growth["state"](p) == before and model.calls[calls:] == ["ADVANCEMENT"] and model.reviews == 2
        third(p, "CHOOSE")
        p.reject("GROWTH", decision="REVIEW")
        assert first_award(p) == preserved["p1"]
        thirds.append(level_three(p, 1, preserved["p1"]))
        for index, seat in enumerate(list(p.classes)[1:], 1):
            handoff(p, seat)
            growth["growth"](p, "CHOOSE")
            awards.append(level_two(p, index))
            preserved[seat] = first_award(p)
            third(p, "CHOOSE")
            thirds.append(level_three(p, index + 1, preserved[seat]))
        assert model.reviews == 2 and len(model.reviewed) == 2
        for seat, basis in p.classes.items():
            handoff(p, seat)
            third(p, "EARNED", 3)
            assert first_award(p) == preserved[seat]
            growth["scene"](p, "Проверяю иной проход после третьего уровня, сохраняя все прежние последствия.")
            third(p, "EARNED", 3)
            for decision in ("REVIEW", "FIXED", "ROLL"):
                inputs = dict(decision=decision)
                if decision != "REVIEW":
                    inputs["subclass"] = SUBCLASSES[basis]
                p.reject("GROWTH", **inputs)
                attempts.append(dict(seat=seat, basis=basis, decision=decision, status=400))
        before = growth["state"](p)
        p.resume(p.step("CONTINUE"))
        p.checkpoint()
        assert growth["state"](p) == before
        for seat in p.classes:
            handoff(p, seat)
            third(p, "EARNED", 3)
            assert first_award(p) == preserved[seat]
        revisions = growth["history"](p, awards, thirds)
        with growth["database"](folder) as db:
            assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
            assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert not model.failures, model.failures
        row = dict(status="PASS", classes=classes, seats=len(classes), firstAwards=awards, thirdAwards=thirds,
                   attempts=attempts, reached=3, firstBoundary="3->4", continuation=True, restarts=p.restarts,
                   handoffs=p.handoffs, events=revisions, reviews=model.review_windows,
                   independentlyCaughtUp=True, firstAwardPreserved=True, exactReceiptRetries=True,
                   scope="PACKAGED_JVM_STREAM_SQLITE", provider="SCRIPTED", controller="SCRIPTED",
                   humanAcceptance=False, limitation="No browser, physical phone, live AI or human acceptance")
        write(folder / "proof.json", row)
        return row
    finally:
        write(folder / "views.json", p.views)
        p.restart()


def main():
    args = sys.argv[1:]
    old_cap = "--expect-old-cap" in args
    if old_cap:
        args.remove("--expect-old-cap")
    if not __debug__ or len(args) != 2:
        raise SystemExit(__doc__ + "Assertions must be enabled.")
    home, root = (Path(arg).resolve() for arg in args)
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="INCOMPLETE", target=3, controller="SCRIPTED", provider="SCRIPTED",
                  humanAcceptance=False, tables=[], distribution=str(home), expectedOldCap=old_cap, jars={
                      p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    provider = growth["Provider"] if old_cap else Provider
    with HTTPServer(("127.0.0.1", 0), provider) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-level-boundary", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for n, classes in enumerate(growth["TABLES"], 1):
                run = measure_old_cap if old_cap else measure
                report["tables"].append(run(home, root / f"table-{n}", env, model, classes))
                write(root / "proof.json", report)
            assert len({c for row in report["tables"] for c in row["classes"]}) == 12
            assert {row.get("seats", len(row["classes"])) for row in report["tables"]} == {1, 2, 3, 4}
            assert sum(len(row["attempts"]) for row in report["tables"]) == 36
            report.update(status="OLD_CAP_CONFIRMED_RED" if old_cap else "PASS", reached=2 if old_cap else 3,
                          firstBoundary="2->3" if old_cap else "3->4", unreachableAfterRejection=list(range(4, 11)))
            print("Old L2 cap confirmed (RED for L3)." if old_cap else
                  "12 classes reached level 3 across 1-4 seats; transition 3->4 rejected 36 times; restarts/retries replayed.")
        except Exception as error:
            report.update(status="FAIL", error=type(error).__name__ + ": " + str(error))
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            report["providerFailures"] = getattr(model, "failures", [])
            write(root / "proof.json", report)
            model.shutdown()


if __name__ == "__main__":
    main()
