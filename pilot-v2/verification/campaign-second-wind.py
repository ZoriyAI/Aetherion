#!/usr/bin/env python3
"""ADR-0090 SCRIPTED proof: python3 -B campaign-second-wind.py DIST NEW_OUTPUT [RU|EN].
Packaged JVM stream, fresh synthetic two-hero campaign, read-only SQLite and backup
into two NEW branch folders only. No SQL state edits, forced dice or file deletion.
JAVA_HOME selects the packaged JVM; assertions must be enabled. No live AI,
browser, physical phone or human acceptance. Retains every save and request.
"""
import copy
import hashlib
import io
import json
import os
import runpy
import sqlite3
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

verify_deltas = runpy.run_path(str(Path(__file__).with_name("campaign-player-agency.py")))["verify_deltas"]
growth = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))
endings, bots = growth["endings"], growth["bots"]
stored, database, write = growth["stored"], growth["database"], growth["write"]


SCENES = runpy.run_path(str(Path(__file__).with_name("fighter-scenes.py")))["SCENES"]


class Provider(growth["Provider"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        role = schema["name"]
        if role not in ("CHECK", "ARCHITECT") and not (role == "GM" and self.server.checking):
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append(role)
        try:
            text = getattr(self.server, "text", SCENES["RU"])
            props = schema["schema"]["properties"]
            if role == "ARCHITECT":
                answer = {key: text["architect"][key] for key in props}
            elif role == "CHECK":
                answer = dict(skill="PERSUASION", ability="CHA", dc="30", onSuccess=text["success"], onFailure=text["failure"])
            else:
                answer = dict(kind="RULE", reply=text["question"], development="")
            assert set(answer) == set(props) == set(schema["schema"]["required"])
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted Second Wind provider failed"
            self.send_response(500)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def resource(p, left):
    pools = [r for r in p.view["runtime"]["resources"] if r["pool"] == "SECOND_WIND"]
    assert pools == [dict(pool="SECOND_WIND", left=left, maximum=2)], pools


def spend(p, left):
    resource(p, left)
    assert p.view.get("canSecondWind") is True
    actor, minute, calls = copy.deepcopy(p.view["runtime"]), p.view["minute"], list(p.model.calls)
    p.reject("SECOND_WIND", target="p2")
    command = p.step("SECOND_WIND")
    assert command["input"] == {}
    result = p.view["windResult"]
    assert set(result) == {"face", "healed"} and 1 <= result["face"] <= 10
    assert result["healed"] == 0 and actor["currentHp"] == actor["maxHp"]
    resource(p, left - 1)
    assert p.view["minute"] == minute and p.model.calls == calls
    expected = copy.deepcopy(actor)
    expected["resources"] = p.view["runtime"]["resources"]
    assert p.view["runtime"] == expected
    p.checkpoint(command)
    p.step("CONTINUE")
    assert p.view["windResult"] == result
    return result


def short_rest(p):
    p.model.resting = True
    minute = p.view["minute"]
    p.say(p.model.text["rest"])
    p.model.resting = False
    p.step("CONFIRM")
    assert p.view["minute"] == minute + 60
    resource(p, 1)
    command = p.step("REST_SPEND")
    p.checkpoint(command)
    resource(p, 1)
    p.step("REST_FINISH")
    resource(p, 1)


def advance(p):
    for i, (words, reply, development) in enumerate(p.model.text["scenes"]):
        p.model.outcome = (reply, development)
        growth["scene"](p, words)
        if i == 0:
            p.step("GROWTH", decision="REVIEW")
            growth["growth"](p, "WAIT")
    p.checkpoint(p.step("GROWTH", decision="REVIEW"))
    growth["growth"](p, "CHOOSE")
    p.checkpoint(p.step("CONTINUE"))
    award = growth["choose"](p, 0)
    growth["growth"](p, "EARNED", 2)
    resource(p, 1)
    return award


def pending_check(p):
    p.model.checking = True
    before = copy.deepcopy(stored(p.folder)[1])
    p.say(p.model.text["words"])
    p.model.checking = False
    assert p.view["plan"]["dc"] == 30 and p.view["plan"]["ability"] == "CHA"
    calls, plan, pending = list(p.model.calls), copy.deepcopy(p.view["plan"]), copy.deepcopy(p.view["pending"])
    command = p.step("ROLL")
    mind = p.view.get("tacticalMind")
    assert mind is not None, "ADR-0090 missing Tactical Mind after a real failed level-2 ability check"
    assert set(mind) == {"roll", "dice", "total"} and mind["dice"] == [mind["roll"]]
    assert 1 <= mind["roll"] <= 20 and mind["total"] == mind["roll"] - 1
    assert p.view["plan"] == plan and p.view["pending"] == pending
    assert stored(p.folder)[1]["base"]["story"] == before["base"]["story"]
    assert p.model.calls == calls and p.view.get("canSecondWind") is not True
    resource(p, 1)
    p.checkpoint(command)
    p.checkpoint(p.step("CONTINUE"))
    assert p.view["tacticalMind"] == mind
    for inputs in ({}, {"use": 1}, {"use": "true"}, {"use": True, "extra": 1}):
        p.reject("TACTICAL_MIND", **inputs)
    p.reject("SECOND_WIND")
    p.reject("PASS", next="p2")
    return copy.deepcopy(mind)


def clone(p, folder):
    p.restart()
    folder.mkdir(mode=0o700, exist_ok=False)
    with database(p.folder) as source, sqlite3.connect(folder / "campaign.sqlite") as target:
        source.backup(target)
    branch = p.model.active = endings["Ending"](p.home, folder, p.env, p.model)
    branch.response, branch.events = copy.deepcopy(p.response), list(p.events)
    branch.handoffs, branch.restarts = 0, 0
    assert stored(folder) == stored(p.folder), "SQLite backup changed the pending campaign"
    branch.resume()
    return branch


def resolve(p, use, mind):
    before, calls = copy.deepcopy(stored(p.folder)[1]), list(p.model.calls)
    command = p.step("TACTICAL_MIND", use=use)
    last, result = p.view["lastRoll"], p.view.get("mindResult")
    assert p.view.get("tacticalMind") is None and p.view["plan"] is None and p.view["pending"] is None
    assert last["roll"] == mind["roll"] and last["success"] is False and last["dc"] == 30
    if use:
        assert set(result) == {"face", "spent"} and 1 <= result["face"] <= 10 and result["spent"] is False
        assert last["dice"] == mind["dice"] + [result["face"]] and last["total"] == mind["total"] + result["face"]
    else:
        assert result is None and last["dice"] == mind["dice"] and last["total"] == mind["total"]
    after = stored(p.folder)[1]
    assert after["actors"] == before["actors"] and after["minute"] == before["minute"]
    assert len(after["base"]["story"]["history"]) == len(before["base"]["story"]["history"]) + 1
    assert p.model.calls == calls
    resource(p, 1)
    p.checkpoint(command)
    p.checkpoint(p.step("CONTINUE"))
    assert p.view["lastRoll"] == last and p.view.get("mindResult") == result and p.model.calls == calls
    p.reject("TACTICAL_MIND", use=True)
    return dict(use=use, original=mind, lastRoll=last, mindResult=result, exactReplayAfterNewJvm=True)


def handoff(p):
    actors, calls = copy.deepcopy(stored(p.folder)[1]["actors"]), list(p.model.calls)
    p.step("PASS", next="p2")
    assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat="p2")
    p.checkpoint()
    p.reject("SECOND_WIND")
    p.reject("TACTICAL_MIND", use=True)
    p.step("REVEAL")
    resource(p, 2)
    assert p.view.get("mindResult") is None and p.view.get("windResult") is None
    p.seat("p1")
    resource(p, 1)
    assert stored(p.folder)[1]["actors"] == actors and p.model.calls == calls


def scenario(home, root, env, model):
    p = growth["setup"](home, root / "campaign", env, model, ("FIGHTER", "FIGHTER"),
                        names=model.text["names"], premise=model.text["premise"])
    spent = [spend(p, 2), spend(p, 1)]
    assert "canSecondWind" not in p.view
    p.reject("SECOND_WIND")
    short_rest(p)
    award, mind = advance(p), pending_check(p)
    source_revision = verify_deltas(p.folder, *stored(p.folder))
    branches = []
    for use in (False, True):
        branch = clone(p, root / ("use-true" if use else "use-false"))
        try:
            result = resolve(branch, use, mind)
            handoff(branch)
            assert [row[2:6] for row in stored(branch.folder)[0]] == branch.events
            result["reconstructed"] = verify_deltas(branch.folder, *stored(branch.folder))
            branches.append(result)
        finally:
            write(branch.folder / "views.json", branch.views)
            branch.restart()
    with database(p.folder) as db:
        assert db.execute("SELECT COUNT(*) FROM campaign_verbs WHERE verb IN ('SECOND_WIND','TACTICAL_MIND')").fetchone() == (2,)
    write(p.folder / "views.json", p.views)
    return dict(spends=spent, award=award, branches=branches, sourceRevision=source_revision,
                handoffPrivacy=True, shortRestRecoversOne=True)


def main():
    if not __debug__ or len(sys.argv) not in (3, 4) or (len(sys.argv) == 4 and sys.argv[3] not in SCENES):
        raise SystemExit(__doc__ + "\nRequired: DIST NEW_OUTPUT (assertions enabled).")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:3])
    locale = sys.argv[3] if len(sys.argv) == 4 else "RU"
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", locale=locale, provider="SCRIPTED", playerController="SCRIPTED", scope="PACKAGED_JVM_STREAM_SQLITE",
                  distribution=str(home), jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))},
                  limitation="No live AI, browser, physical phone, success-charge branch or human acceptance; no RNG instrumentation")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.text = SCENES[locale]
        model.calls, model.failures, model.public, model.review_windows = [], [], [], []
        model.reviews, model.resting, model.checking = 0, False, False
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-second-wind", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            report["campaign"] = scenario(home, root, env, model)
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["error"] = "FAIL", type(error).__name__ + ": " + str(error)
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            if hasattr(model, "active"):
                write(model.active.folder / "views.json", model.active.views)
                model.active.restart()
            report["modelCalls"], report["providerFailures"] = model.calls, model.failures
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
