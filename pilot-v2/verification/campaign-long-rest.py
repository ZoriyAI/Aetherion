"""Packaged campaign Long Rest progress, replay and restart regression.

Usage: python3 -B verification/campaign-long-rest.py DIST NEW_OUTPUT
Uses a scripted model only for intent classification and world creation.
Each command starts a fresh shipping JVM. Retains the synthetic save and proof.
No live model, browser, physical phone or human acceptance is implied.
"""
import io
import json
import os
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).with_name("campaign-spells.py")))
Probe, stored = shared["Probe"], shared["stored"]
SHORT_WORDS = "Отдыхаю один час в безопасном дворе."
LONG_WORDS = "Отдыхаю восемь часов в безопасном дворе."


class Provider(shared["Model"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        if schema["name"] == "GM":
            self.server.calls.append("GM")
            answer = dict(kind="SCENE", reply="Отдыхать пока нельзя.", development="Прошлый долгий отдых ещё не восстановился.")
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if schema["name"] != "ACTIVITY":
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append("ACTIVITY")
        context = json.loads(request["messages"][1]["content"])
        if context["current"] == SHORT_WORDS:
            kind = "SHORT" if "SHORT" in context["activities"] else "NONE"
        else:
            assert context["current"] == LONG_WORDS
            kind = "LONG" if "LONG" in context["activities"] else "NONE"
        body = json.dumps(dict(choices=[dict(finish_reason="stop",
                          message=dict(content=json.dumps(dict(kind=kind, reply=""))))])).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def checkpoint(p, cmd=None):
    if hasattr(p, "checkpoint"):
        p.checkpoint(cmd)
    else:
        p.resume(cmd)


def progress(p, minute, rested, asleep, light, required=480, interruptions=0, phase="RESTING", cause=None):
    view = p.view["rest"]
    expected = dict(kind="LONG", phase=phase, rested=rested, asleep=asleep, light=light,
                    required=required, interruptions=interruptions,
                    canFinish=phase == "RESTING" and rested >= required and asleep >= 360,
                    cause=cause, canSpend=False)
    assert view == expected, ("Long rest projection", view, expected)
    assert p.view["minute"] == minute
    snapshot = stored(p.folder)[1]
    window = snapshot["rest"]["long"]
    assert window["started"] == minute - rested
    steps = window["steps"]
    assert all(step["kind"] in ("SLEEP", "LIGHT_ACTIVITY", "SLEEP_UNTIL_COMPLETE")
               and (step["value"] > 0 if step["kind"] == "SLEEP_UNTIL_COMPLETE" else step["value"] == 60)
               and step["cause"] is None and step["face"] is None for step in steps)
    assert sum(step["value"] for step in steps if step["kind"] in ("SLEEP", "SLEEP_UNTIL_COMPLETE")) == asleep
    assert sum(step["value"] for step in steps if step["kind"] == "LIGHT_ACTIVITY") == light


def pool(actor, name):
    return next(resource["left"] for resource in actor["resources"] if resource["pool"] == name)


def assert_not_recovered(p, spent_actor):
    actor = stored(p.folder)[1]["actors"]["p1"]
    assert actor["currentHp"] == spent_actor["currentHp"]
    assert actor["availableHitDice"] == spent_actor["availableHitDice"]
    assert actor["slots"] == spent_actor["slots"]
    assert pool(actor, "SECOND_WIND") == pool(spent_actor, "SECOND_WIND")
    assert actor["lastLongRest"] == spent_actor["lastLongRest"]


def spend_before_long_rest(p):
    initial = stored(p.folder)[1]["actors"]["p1"]
    assert initial["availableHitDice"] == [10]
    assert pool(p.view["runtime"], "SECOND_WIND") == 2

    minute = p.view["minute"]
    line = dict(seat=p.view["seat"], kind="FREE", thread=None, words=SHORT_WORDS)
    p.step("SPEAK", line=line, confirmed=True)
    assert p.view["activity"]["kind"] == "SHORT"
    p.step("CONFIRM")
    assert p.view["minute"] == minute + 60
    assert p.view["rest"]["canSpend"] is True
    before_spend = stored(p.folder)[1]["actors"]["p1"]
    assert before_spend["availableHitDice"] == [10]
    spend = p.step("REST_SPEND")
    after_spend = stored(p.folder)[1]["actors"]["p1"]
    assert after_spend["availableHitDice"] == []
    assert pool(p.view["runtime"], "SECOND_WIND") == 2
    checkpoint(p, spend)
    p.resume(spend)
    p.step("REST_FINISH")
    wind = p.step("SECOND_WIND")
    after_wind = stored(p.folder)[1]["actors"]["p1"]
    assert after_wind["availableHitDice"] == []
    assert pool(after_wind, "SECOND_WIND") == 1
    assert after_wind["currentHp"] == after_wind["maxHp"]
    assert p.view["windResult"]["healed"] == 0
    checkpoint(p, wind)
    p.resume(wind)
    return after_wind


def complete_long(p, mixed=False, spent_actor=None):
    """Complete an already confirmed Long Rest using server-owned 60-minute steps."""
    minute = p.view["minute"]
    progress(p, minute, 0, 0, 0)
    checkpoint(p)
    light = 0
    for n in range(1, 4 if mixed else 9):
        activity = "LIGHT_ACTIVITY" if mixed and n <= 2 else "SLEEP"
        if activity == "LIGHT_ACTIVITY":
            light += 60
        cmd = p.step("REST_STEP", activity=activity)
        progress(p, minute + 60 * n, 60 * n, 60 * n - light, light)
        if spent_actor is not None:
            assert_not_recovered(p, spent_actor)
        checkpoint(p, cmd)
    if mixed:
        cmd = p.step("REST_STEP", activity="SLEEP", untilComplete=True)
        progress(p, minute + 480, 480, 480 - light, light)
        if spent_actor is not None:
            assert_not_recovered(p, spent_actor)
        assert stored(p.folder)[1]["rest"]["long"]["steps"][-1] == dict(
            kind="SLEEP_UNTIL_COMPLETE", value=300, cause=None, face=None)
        checkpoint(p, cmd)
    p.reject("REST_STEP", activity="SLEEP", untilComplete=True)
    cmd = p.step("REST_FINISH")
    assert p.view["minute"] == minute + 480 and p.view["rest"] is None
    checkpoint(p, cmd)


def setup(p):
    p.step("CREATE", starter="p1", heroes=[dict(seat="p1", character="Ари", basis="FIGHTER", skin=None)],
           premise="В городе на реке есть тихий двор и старые ворота.")
    p.step("ACCEPT")
    p.step("SHEET", strength=10, dexterity=14, constitution=14, intelligence=10, wisdom=12, charisma=8,
           classSkills=["PERCEPTION", "SURVIVAL"], background="SOLDIER", expertise=[],
           armor="CHAIN_MAIL", shield=True, defense="STANDARD", order="NONE")
    assert p.view["phase"] == "PLAY"
    checkpoint(p)


def propose(p):
    before = stored(p.folder)[1]
    line = dict(seat=p.view["seat"], kind="FREE", thread=None, words=LONG_WORDS)
    cmd = p.step("SPEAK", line=line, confirmed=True)
    assert p.view["activity"]["kind"] == "LONG"
    assert p.view["minute"] == before["minute"]
    assert stored(p.folder)[1]["actors"] == before["actors"]
    checkpoint(p, cmd)


def run(p):
    setup(p)
    spent_actor = spend_before_long_rest(p)
    propose(p)
    initial = stored(p.folder)[1]
    cmd = p.step("CONFIRM")
    minute = initial["minute"]
    progress(p, minute, 0, 0, 0)
    assert stored(p.folder)[1]["actors"] == initial["actors"]
    checkpoint(p, cmd)
    p.reject("REST_FINISH")
    p.reject("REST_SPEND")
    p.reject("REST_RESUME")
    p.reject("REST_STEP", activity="SLEEP", minutes=999)
    p.reject("REST_STEP", activity="INVALID")
    p.reject("REST_STEP", activity="LIGHT_ACTIVITY", untilComplete=True)
    p.reject("REST_STEP", activity="SLEEP", untilComplete=False)
    cmd = p.step("REST_STEP", activity="LIGHT_ACTIVITY")
    progress(p, minute + 60, 60, 0, 60)
    checkpoint(p, cmd)
    cmd = p.step("REST_STEP", activity="LIGHT_ACTIVITY")
    progress(p, minute + 120, 120, 0, 120)
    checkpoint(p, cmd)
    p.reject("REST_STEP", activity="LIGHT_ACTIVITY")
    # Voluntary stop preserves time and does not grant long-rest recovery.
    stopped = p.step("REST_STOP")
    assert p.view["minute"] == minute + 120 and p.view["rest"] is None
    assert stored(p.folder)[1]["actors"] == initial["actors"]
    checkpoint(p, stopped)
    p.reject("REST_FINISH")
    propose(p)
    p.step("CONFIRM")
    complete_long(p, mixed=True, spent_actor=spent_actor)
    after = stored(p.folder)[1]
    assert after["actors"]["p1"]["lastLongRest"] == minute + 600
    assert after["minute"] == minute + 600
    assert after["actors"]["p1"]["currentHp"] == after["actors"]["p1"]["maxHp"]
    assert after["actors"]["p1"]["availableHitDice"] == [10]
    assert pool(after["actors"]["p1"], "SECOND_WIND") == 2
    p.reject("REST_FINISH")
    # The 16-hour eligibility gate suppresses another immediate long rest.
    p.step("SPEAK", line=dict(seat="p1", kind="FREE", thread=None, words=LONG_WORDS), confirmed=True)
    assert not p.view.get("activity") or p.view["activity"]["kind"] != "LONG"
    checkpoint(p)
    return dict(startMinute=minute, completedMinute=after["minute"], stoppedAt=minute + 120,
                lastLongRest=after["actors"]["p1"]["lastLongRest"],
                restoredHitDice=after["actors"]["p1"]["availableHitDice"],
                secondWind=pool(after["actors"]["p1"], "SECOND_WIND"))


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    save = root / "campaign"
    save.mkdir(mode=0o700)
    tmp = root / "tmp"
    tmp.mkdir(mode=0o700)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", scope="PACKAGED_JVM_CLI_SQLITE",
                  limitation="No live model, browser, physical phone or human acceptance")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.calls = []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
        env.update(AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-long-rest",
                   AETHERION_RECALL="0", HOME=str(root),
                   JAVA_OPTS=f"-Djava.io.tmpdir={tmp} -Duser.home={root}")
        p = Probe(home, save, env, model)
        try:
            report.update(run(p))
            report["status"] = "PASS"
        except Exception as error:
            report.update(status="FAIL", error=type(error).__name__ + ": " + str(error))
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            model.shutdown()
            report["modelCalls"] = model.calls
            (root / "proof.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("PASS: long-rest steps, stop, completion, fresh JVM readback and exact replay")


if __name__ == "__main__":
    main()
