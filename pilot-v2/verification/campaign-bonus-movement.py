#!/usr/bin/env python3
"""SCRIPTED packaged proof: campaign-bonus-movement.py DIST NEW_OUTPUT [--en].
Creates solo Monk/Rogue campaigns and earns level 2 through real GROWTH commands.
Retains ready.json and both campaign/ saves before activation for browser/live checks.
Read-only SQLite plus backup branches; no SQL edits, RNG replacement or deletion.
No live AI, browser, physical phone or human acceptance. JAVA_HOME selects JDK21.
"""
import argparse
import copy
import hashlib
import io
import json
import runpy
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

s = runpy.run_path(str(Path(__file__).with_name("surge-support.py")))
growth, wind, stored, write = (s[key] for key in ("growth", "wind", "stored", "write"))
long_rest = runpy.run_path(str(Path(__file__).with_name("campaign-long-rest.py")))
ORDERS = dict(MONK=("PATIENT_DEFENSE", "PATIENT_DEFENSE_FOCUS", "STEP_OF_WIND", "STEP_OF_WIND_FOCUS"),
              ROGUE=("CUNNING_DASH", "CUNNING_DISENGAGE"))


class Provider(s["Provider"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        if schema["name"] != "ACTIVITY":
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append("ACTIVITY")
        try:
            context = json.loads(request["messages"][1]["content"])
            choices = {self.server.duel_words: "DUEL", self.server.text["rest"]: "SHORT", self.server.long_words: "LONG"}
            kind = choices.get(context["current"], "NONE")
            assert kind == "NONE" or kind in context["activities"], (kind, context["activities"])
            answer = dict(kind=kind, reply="")
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            self.send_response(500)
            body = b"Scripted bonus movement activity failed"
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def retain(p):
    write(p.folder / "views.json", p.views)
    p.restart()


def state(p):
    return stored(p.folder)[1]


def focus(p, left):
    rows = [r for r in p.view["runtime"]["resources"] if r["pool"] == "FOCUS"]
    assert rows == [dict(pool="FOCUS", left=left, maximum=2)], "Missing/incorrect L2 focus: " + repr(rows)


def prepare(home, root, env, model, basis):
    root.mkdir(mode=0o700)
    model.public, model.review_windows, model.reviews = [], [], 0
    model.outcome = None
    p = growth["setup"](home, root / "preparation", env, model, (basis,), names=model.text["names"], premise=model.text["premise"])
    for index, (words, reply, development) in enumerate(model.text["scenes"]):
        model.outcome = reply, development
        growth["scene"](p, words)
        if index == 0:
            p.step("GROWTH", decision="REVIEW")
            growth["growth"](p, "WAIT")
    p.checkpoint(p.step("GROWTH", decision="REVIEW"))
    growth["growth"](p, "CHOOSE")
    p.checkpoint(p.step("CONTINUE"))
    award = growth["choose"](p, 0)
    s["enter_duel"](p)
    source = wind["clone"](p, root / "campaign")
    retain(p)
    write(source.folder / "pending-response.json", source.response)
    write(source.folder / "pending-proof.json", dict(provider="SCRIPTED", playerController="SCRIPTED", locale=model.locale,
          stage="LEVEL_2_OWN_TURN_BEFORE_BONUS_MOVEMENT", basis=basis, award=award, reconstructedRevisions=s["history"](source)))
    retain(source)
    return source


def reject(p, order):
    before, calls = stored(p.folder), list(p.model.calls)
    for extra in (dict(target="npc"), dict(use=True), dict(dice=[]), dict(focus=0)):
        p.reject("BATTLE", order=order, **extra)
    p.reject("BATTLE", seat="missing", order=order)
    p.call(dict(p.command("BATTLE", order=order), expected=p.view["revision"] - 1), 409)
    assert stored(p.folder) == before and p.model.calls == calls, "Rejected command mutated state or called AI"


def activate(p, basis, order, stacked=False):
    speed = 40 if basis == "MONK" else 30
    assert p.view["battle"]["movementLeft"] == speed
    if stacked:
        s["battle"](p, "DASH")
        assert p.view["battle"]["movementLeft"] == speed * 2
    reject(p, order)
    command, before, after = s["battle"](p, order)
    expected = copy.deepcopy(before["actors"])
    pools = expected["p1"]["resources"]
    next(r for r in pools if r["pool"] == "BONUS_ACTION")["left"] = 0
    if order.endswith("_FOCUS"):
        counter = next((r for r in pools if r["pool"] == "FOCUS"), None)
        if counter is None:
            pools.append(dict(pool="FOCUS", left=1, maximum=2))
        else:
            counter["left"] -= 1
    if "DASH" in order or "STEP_OF_WIND" in order:
        expected["p1"]["movementLeft"] += speed
    for actors in (expected, after["actors"]):
        for actor in actors.values():
            actor["resources"] = sorted(actor["resources"], key=lambda r: r["pool"])
    assert after["actors"] == expected, "Wrong action/focus/movement cost or unrelated actor mutation"
    battle = copy.deepcopy(p.view["battle"])
    assert battle["next"] == "p1" and not battle["reaction"] and battle["canAct"] == (not stacked)
    disengaged = "DISENGAGE" in order or "PATIENT_DEFENSE" in order or order == "STEP_OF_WIND_FOCUS"
    assert battle.get("disengaged", False) is disengaged, "Disengage projection missing or incorrect"
    assert battle.get("jumpDoubled", False) is (order == "STEP_OF_WIND_FOCUS"), "Jump modifier missing or incorrect"
    assert ("p1" in battle.get("dodging", [])) is (order == "PATIENT_DEFENSE_FOCUS")
    assert after["base"]["story"] == before["base"]["story"] and after["residents"] == before["residents"]
    if basis == "MONK":
        focus(p, 1 if order.endswith("_FOCUS") else 2)
    p.checkpoint(command)
    p.call(dict(command, input=dict(order="END_TURN")), 409)
    p.resume(command)
    p.checkpoint(p.step("CONTINUE"))
    assert p.view["battle"] == battle, "Restart/CONTINUE changed the committed turn"
    p.reject("BATTLE", order=order)
    assert not any(o in p.view["battle"]["legal"] for o in ORDERS[basis]), "Spent bonus still offered"
    return dict(order=order, stacked=stacked, battle=battle, exactRetryAndRestart=True, staleRejected=True)


def next_turn(p, left):
    s["battle"](p, "END_TURN")
    p.step("NPC_STEP")
    battle = p.view["battle"]
    assert battle["next"] == "p1" and not battle.get("jumpDoubled", False) and not battle.get("disengaged", False)
    assert "p1" not in battle.get("dodging", []) and battle["movementLeft"] == 40
    focus(p, left)


def recover(p, short):
    next_turn(p, 1)
    s["battle"](p, "STEP_OF_WIND_FOCUS")
    focus(p, 0)
    next_turn(p, 0)
    p.reject("BATTLE", order="PATIENT_DEFENSE_FOCUS")
    p.reject("BATTLE", order="STEP_OF_WIND_FOCUS")
    assert all(o in p.view["battle"]["legal"] for o in ("PATIENT_DEFENSE", "STEP_OF_WIND"))
    s["battle"](p, "PATIENT_DEFENSE")
    focus(p, 0)
    s["battle"](p, "END_TURN")
    p.model.finish = True
    try:
        p.step("NPC_STEP")
    finally:
        p.model.finish = False
    assert p.view["battle"]["ended"] and p.view["battle"]["outcome"] == "TRUCE"
    before = p.view["minute"]
    focus(p, 0)
    p.say(p.model.text["rest"] if short else p.model.long_words)
    p.checkpoint(p.step("CONFIRM"))
    if short:
        assert p.view["minute"] == before + 60
        focus(p, 2)
        p.checkpoint(p.step("REST_FINISH"))
        focus(p, 2)
    else:
        assert p.view["minute"] == before
        focus(p, 0)
        long_rest["complete_long"](p)
        assert p.view["minute"] == before + 480
        focus(p, 2)
    return dict(depletedFocusRejectsPaidKeepsFree=True, nextTurnExpiresFlags=True,
                restFromEmpty="SHORT" if short else "LONG", focusRestored=2)


def verify(source, root, basis):
    original, results = stored(source.folder), []
    if basis == "MONK":
        focus(source, 2)
    assert source.view["battle"]["movementLeft"] == (40 if basis == "MONK" else 30), "L2 unarmored Speed must add exactly 10 feet only for Monk"
    for order in ORDERS[basis]:
        assert order in source.view["battle"]["legal"], "Missing bonus order: " + order
        for stacked in ((False, True) if "DASH" in order or "STEP_OF_WIND" in order else (False,)):
            p = wind["clone"](source, root / (order.lower() + ("-stack" if stacked else "")))
            try:
                result = activate(p, basis, order, stacked)
                if order.endswith("_FOCUS") and not stacked:
                    result.update(recover(p, order == "PATIENT_DEFENSE_FOCUS"))
                result["reconstructedRevisions"] = s["history"](p)
                results.append(result)
            finally:
                retain(p)
    assert stored(source.folder) == original, "Branches changed the reusable browser seed"
    return dict(pendingCampaign=str(source.folder / "campaign.sqlite"), pendingSourcePreserved=True, branches=results)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda v: Path(v).resolve())
    parser.add_argument("new_output", type=lambda v: Path(v).resolve())
    parser.add_argument("--en", action="store_true")
    args = parser.parse_args()
    assert __debug__, "Run without -O"
    home, root, locale = args.dist, args.new_output, "EN" if args.en else "RU"
    assert all((home / path).is_file() for path in ("bin/server-app", "data/catalog-v2.sqlite"))
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", locale=locale, provider="SCRIPTED", playerController="SCRIPTED", distribution=str(home),
                  scope="PACKAGED_JVM_STREAM_SQLITE", limitation="No live AI, browser, phone, group battle or human acceptance; no RNG instrumentation",
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.locale, model.calls, model.failures = locale, [], []
        model.text, model.duel_words = s["campaign_text"](locale)
        model.long_words = "Сплю восемь часов в безопасном дворе." if locale == "RU" else "I sleep eight hours in the safe yard."
        model.resting, model.checking, model.dueling, model.finish = False, False, False, False
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = s["support"]["environment"](model.server_port)
        env["AETHERION_AI_MODEL"] = "scripted-bonus-movement"
        try:
            sources = {basis: prepare(home, root / basis.lower(), env, model, basis) for basis in ORDERS}
            write(root / "ready.json", dict(locale=locale, campaigns={b: dict(folder=str(p.folder), orders=ORDERS[b]) for b, p in sources.items()}))
            report["campaigns"] = {b: verify(p, root / b.lower(), b) for b, p in sources.items()}
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["error"] = "FAIL", type(error).__name__ + ": " + str(error)
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            if hasattr(model, "active"):
                retain(model.active)
            report.update(modelCalls=model.calls, providerFailures=model.failures)
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
