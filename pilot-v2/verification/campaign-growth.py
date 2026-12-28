#!/usr/bin/env python3
"""ADR-0081 SCRIPTED proof: python3 -B campaign-growth.py DIST NEW_OUTPUT.
Five retained synthetic campaigns: 1/2/3/4 seats plus two missing classes, two evenings.
Packaged JVM stream and read-only SQLite only; no live AI, browser, phone or human acceptance.
JAVA_HOME selects the packaged JVM. NEW_OUTPUT must not already exist. No files are deleted.
"""
import copy
import hashlib
import io
import json
import os
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

endings = runpy.run_path(str(Path(__file__).with_name("campaign-endings.py")))
bots, stored, database, write = (endings[key] for key in ("bots", "stored", "database", "write"))
TABLES = (("BARBARIAN",), ("WIZARD", "CLERIC"), ("WARLOCK", "FIGHTER", "ROGUE"),
          ("BARD", "DRUID", "PALADIN", "RANGER"), ("SORCERER", "MONK"))
SKILLS = ("PERCEPTION SURVIVAL", "ARCANA HISTORY", "MEDICINE PERSUASION", "ARCANA DECEPTION",
          "PERCEPTION SURVIVAL", "ACROBATICS PERCEPTION INVESTIGATION PERSUASION", "ARCANA HISTORY PERCEPTION",
          "NATURE SURVIVAL", "MEDICINE PERSUASION", "NATURE SURVIVAL PERCEPTION", "ARCANA DECEPTION", "ACROBATICS STEALTH")
CLASS_SKILLS = dict(zip((b for table in TABLES for b in table), (s.split() for s in SKILLS)))
DICE = dict(BARBARIAN=12, FIGHTER=10, PALADIN=10, RANGER=10, SORCERER=6, WIZARD=6,
            BARD=8, CLERIC=8, DRUID=8, MONK=8, ROGUE=8, WARLOCK=8)

class Provider(bots["Provider"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        role, context = schema["name"], json.loads(request["messages"][1]["content"])
        if role == "ARCHITECT":
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append(role)
        try:
            if role == "ADVANCEMENT":
                assert set(context) == {"events"} and context["events"], context
                ids = []
                for event in context["events"]:
                    assert set(event) == {"id", "reply", "development"}, event
                    assert type(event["id"]) is int and event["id"] > 0
                    assert (event["reply"], event["development"]) in self.server.public
                    ids.append(event["id"])
                assert len(set(ids)) == len(ids) and ids[0] == 1
                answer = dict(event=0 if self.server.reviews == 0 else 1)
                self.server.review_windows.append(copy.deepcopy(context))
                self.server.reviews += 1
            elif role == "ACTIVITY":
                answer = dict(kind="SHORT" if self.server.resting else "NONE", reply="")
            else:
                assert role == "GM", role
                if context["current"]["kind"] == "QUESTION":
                    answer = dict(kind="ANSWER", reply="Водомер находится во дворе.", development="")
                else:
                    n = len(self.server.public) + 1
                    pair = getattr(self.server, "outcome", None) or (
                        f"Герои сверили отметку {n} без боя.", f"Жители сохранили безопасный проход {n}.")
                    answer = dict(kind="SCENE", reply=pair[0], development=pair[1])
                    self.server.public.append((answer["reply"], answer["development"]))
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"])
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            self.send_response(500)
            body = b"Scripted growth provider failed"
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

def growth(p, mode, level=1):
    g = p.view.get("growth")
    assert g is not None, "ADR-0081 missing growth projection after sheet creation"
    assert set(g) == {"level", "mode", "die", "modifier", "fixedGain", "evidence", "face", "gain"}, g
    die = DICE[p.classes[p.view["seat"]]]
    assert (g["level"], g["mode"], g["die"], g["modifier"], g["fixedGain"]) == (level, mode, die, 2, die // 2 + 3), g
    assert g["evidence"] is None or isinstance(g["evidence"], str) and g["evidence"]
    if level == 1:
        assert g["face"] is None and g["gain"] is None
    return g

def state(p):
    value = stored(p.folder)[1]
    return value["actors"], value["minute"], value["base"]["story"]

def scene(p, words=None):
    before = len(p.model.calls)
    p.say(words or "Сверяю новый безопасный проход у водомера, предлагая свой мирный способ.")
    assert p.model.calls[before:] == ["ACTIVITY", "GM"]
    assert p.view["answer"]["kind"] == "SCENE" and p.view["pending"] is None

def rest(p, spends):
    p.model.resting = True
    before = p.view["minute"]
    p.say("Отдыхаю один час, пока проход остаётся безопасным.")
    p.model.resting = False
    p.step("CONFIRM")
    growth(p, "EARNED" if p.view["growth"]["level"] == 2 else "LOCKED", p.view["growth"]["level"])
    p.reject("GROWTH", decision="FIXED")
    assert p.view["minute"] == before + 60
    for _ in range(spends):
        actor = copy.deepcopy(p.view["runtime"])
        assert p.view["rest"]["canSpend"] is True and actor["availableHitDice"]
        command = p.step("REST_SPEND")
        p.resume(command)
        assert p.view["runtime"]["availableHitDice"] == actor["availableHitDice"][1:]
        assert 1 <= p.view["rest"]["face"] <= actor["availableHitDice"][0]
        assert p.view["minute"] == before + 60 and p.view["runtime"]["resources"] == actor["resources"]
        assert p.view["rest"]["canSpend"] == bool(p.view["runtime"]["availableHitDice"])
    if not p.view["rest"]["canSpend"]:
        p.reject("REST_SPEND")
    p.resume(p.step("REST_FINISH"))

def setup(home, folder, env, model, classes, *, names=("Мира", "Орен", "Лада", "Ян"), premise=None):
    folder.mkdir(mode=0o700)
    p = model.active = endings["Ending"](home, folder, env, model)
    p.handoffs, p.restarts = 0, 0
    p.classes = dict(zip(("p" + str(i + 1) for i in range(len(classes))), classes))
    heroes = [dict(seat=s, character=names[i], basis=b, skin=None) for i, (s, b) in enumerate(p.classes.items())]
    p.step("CREATE", starter="p1", heroes=heroes, premise=premise or bots["PREMISE"])
    p.step("ACCEPT")
    for seat, basis in p.classes.items():
        p.seat(seat)
        assert "growth" not in p.view
        p.reject("GROWTH", decision="FIXED")
        sheet = dict(bots["SHEET"], classSkills=CLASS_SKILLS[basis], armor=None, shield=False,
                     order={"CLERIC": "PROTECTOR", "DRUID": "WARDEN"}.get(basis, "NONE"),
                     expertise=["PERCEPTION", "INVESTIGATION"] if basis == "ROGUE" else [])
        if p.view["spellOptions"]:
            sheet["spells"] = [p.view["spellOptions"][0]]
        p.step("SHEET", **sheet)
        growth(p, "WAIT")
        p.reject("GROWTH", decision="REVIEW")
    p.seat("p1")
    return p

def choose(p, index):
    before = copy.deepcopy(stored(p.folder)[1])
    g = growth(p, "CHOOSE")
    seat, basis = p.view["seat"], p.classes[p.view["seat"]]
    p.reject("GROWTH", decision="FIXED", gain=999)
    if len(p.classes) > 1:
        p.reject("GROWTH", seat=next(s for s in p.classes if s != seat), decision="ROLL")
    stale = dict(p.command("GROWTH", decision="ROLL"), expected=p.view["revision"] - 1)
    p.call(stale, 409)
    assert stored(p.folder)[1] == before
    command = p.step("GROWTH", decision="ROLL" if index % 2 else "FIXED")
    p.checkpoint(command)
    earned = growth(p, "EARNED", 2)
    face, gain = earned["face"], earned["gain"]
    assert (face is None) if index % 2 == 0 else (type(face) is int and 1 <= face <= g["die"])
    assert gain == (g["fixedGain"] if face is None else max(1, face + 2))
    assert earned["evidence"] == g["evidence"] and p.view["stats"]["hp"] == g["die"] + 2 + gain
    expected = copy.deepcopy(before["actors"][seat])
    expected.update(currentHp=expected["currentHp"] + gain, maxHp=expected["maxHp"] + gain,
                    availableHitDice=expected["availableHitDice"] + [g["die"]])
    for slot in expected["slots"]:
        slot["maximum"] = 2 if basis in ("PALADIN", "RANGER", "WARLOCK") else 3
        slot["shortRestRecovery"] = 2 if basis == "WARLOCK" else 0
    assert stored(p.folder)[1]["actors"][seat] == expected
    assert p.view["minute"] == before["minute"]
    p.reject("GROWTH", decision="ROLL")
    p.reject("GROWTH", decision="FIXED")
    return dict(seat=seat, basis=basis, decision=command["input"]["decision"], face=face, gain=gain, revision=p.view["revision"])

def history_hash(tree):
    # CampaignDelta.hash preserves embedded order and orders optional root sections.
    ordered = dict(tree)
    for key in "rally party pack training replayGear spells tacticalPlan market journey parleys placeHistory services commissions finale growth remarks tacticalMind windResult mindResult parleyMind parleyMindRevision handsResult aftercare".split():
        if key in ordered:
            ordered[key] = ordered.pop(key)
    return hashlib.sha256(json.dumps(ordered, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()

def history_snapshot(snapshot):
    # CampaignDelta.tree omits exactly these defaults for historic hash compatibility.
    tree = copy.deepcopy(snapshot)
    for key in "tacticalMind windResult mindResult parleyMind parleyMindRevision handsResult aftercare remarks growth finale services commissions placeHistory parleys journey market tacticalPlan pack replayGear party rally bardicOffer bardicResult bardicGrant".split():
        if key in tree and tree[key] is None:
            tree.pop(key)
    for key in ("training", "spells", "bardicDice"):
        if tree.get(key) == {}:
            tree.pop(key)
    # CampaignDelta.campaignTree omits optional presentation names from snapshots.
    for sheet in (tree.get("base") or {}).get("sheets", {}).values():
        if sheet.get("featureNames") is None:
            sheet.pop("featureNames", None)
    # Match the nested defaults omitted by influenceFields and purchasePositions.
    # A real term or position (including position zero) must still compare exactly.
    for encounter in ("battle", "party"):
        for decision in (tree.get(encounter) or {}).get("decisions", []):
            marker = decision.get("sneakOffer")
            assert marker is None or marker is True, "Malformed persisted Sneak Attack offer"
            hands = decision.get("hands")
            assert (decision.get("key", decision.get("order")) == "LAY_ON_HANDS") == (hands is not None), "Hands payload/order mismatch"
            if hands is not None:
                assert type(hands) is dict and set(hands) == {"target", "points", "cleanse"}, "Malformed persisted hands fields"
                assert type(hands["target"]) is str and hands["target"], "Malformed persisted hands target"
                assert type(hands["points"]) is int and 0 <= hands["points"] <= 100, "Malformed persisted hands points"
                assert type(hands["cleanse"]) is bool and 1 <= hands["points"] + (5 if hands["cleanse"] else 0) <= 100, "Malformed persisted hands cost"
            for key in ("influence", "sneakOffer", "hands"):
                if key in decision and decision[key] is None:
                    decision.pop(key)
    market = tree.get("market") or {}
    if "privateHistoryBefore" in market and market["privateHistoryBefore"] is None:
        market.pop("privateHistoryBefore")
    for purchase in market.get("purchases", []):
        if "position" in purchase and purchase["position"] is None:
            purchase.pop("position")
    return tree

def history(p, awards):
    rows, final = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events
    assert len({r[0] for r in rows}) == 1 and len({r[1] for r in rows}) == 2
    assert [r[2] for r in rows] == list(range(1, len(rows) + 1))
    with database(p.folder) as db:
        assert db.execute("SELECT version FROM flyway_schema_history WHERE success=1 ORDER BY installed_rank DESC LIMIT 1").fetchone() == ("15",)
        assert db.execute("SELECT COUNT(*) FROM campaign_verbs WHERE verb='GROWTH'").fetchone() == (1,)
        assert len(db.execute("PRAGMA foreign_key_list(campaign_events)").fetchall()) == 3
        changes = db.execute("SELECT revision,delta FROM campaign_event_trail ORDER BY revision").fetchall()
    rebuilt, previous, old = {}, None, {}
    for revision, encoded in changes:
        delta = json.loads(encoded)
        assert delta["format"] == 1 and delta["from"] == history_hash(rebuilt)
        assert previous is None or delta["from"] == previous
        for edit in delta["edits"]:
            parent = rebuilt
            for key in edit["path"][:-1]:
                parent = parent[key]
            key = edit["path"][-1]
            if "keep" in edit:
                parent[key] = parent[key][:edit["keep"]] + copy.deepcopy(edit["tail"])
            elif edit.get("absent"):
                parent.pop(key)
            else:
                parent[key] = copy.deepcopy(edit["value"])
        assert delta["to"] == history_hash(rebuilt)
        assert len(rebuilt["base"]["receipts"]) == revision and rebuilt["minute"] == delta["worldMinute"]
        for award in awards:
            if award["revision"] == revision:
                old[award["seat"]] = copy.deepcopy(rebuilt["growth"]["gains"][award["seat"]])
        assert all(rebuilt["growth"]["gains"][seat] == gain for seat, gain in old.items())
        previous = delta["to"]
    assert rebuilt == history_snapshot(final) and len(old) == len(p.classes)
    return len(rows)

def campaign(home, folder, env, model, classes, number):
    model.calls, model.public, model.review_windows, model.reviews, model.resting = [], [], [], 0, False
    p = setup(home, folder, env, model, classes)
    if number == 1:
        rest(p, 1)
    scene(p)
    growth(p, "REVIEW")
    before = state(p)
    denied = p.step("GROWTH", decision="REVIEW")
    p.checkpoint(denied)
    growth(p, "WAIT")
    assert state(p) == before
    p.reject("GROWTH", decision="REVIEW")
    scene(p)
    growth(p, "REVIEW")
    before = state(p)
    approved = p.step("GROWTH", decision="REVIEW")
    p.resume(approved)
    growth(p, "CHOOSE")
    assert state(p) == before and model.reviews == 2
    p.checkpoint()
    continued = p.step("CONTINUE")
    p.resume(continued)
    assert state(p) == before
    awards = []
    for index, seat in enumerate(p.classes):
        p.seat(seat)
        awards.append(choose(p, index + number))
    p.seat("p1")
    rest(p, 1 if number in (1, 2) else 2)
    p.checkpoint()
    for seat in p.classes:
        p.seat(seat)
        growth(p, "EARNED", 2)
    p.checkpoint()
    revisions = history(p, awards)
    p.restart()
    result = dict(status="PASS", provider="SCRIPTED", playerController="SCRIPTED", seats=len(classes), classes=classes,
                  awards=awards, revisions=revisions, sessions=2, restarts=p.restarts, streamProcesses=p.process_count,
                  reviewRejectedThenNewEventApproved=True, replayDidNotRepeatSpendOrRoll=True,
                  reviewWindows=model.review_windows, modelCalls=list(model.calls),
                  scope="PACKAGED_JVM_STREAM_SQLITE", limitation="No browser, physical phone, live AI or human acceptance")
    write(folder / "views.json", p.views)
    write(folder / "proof.json", result)
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return result

def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + "Assertions must be enabled.")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED", tables=[], distribution=str(home),
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-campaign-growth", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for number, classes in enumerate(TABLES, 1):
                report["tables"].append(campaign(home, root / f"table-{number}-seats-{len(classes)}", env, model, classes, number))
                write(root / "proof.json", report)
            assert not model.failures, model.failures
            assert len({b for t in report["tables"] for b in t["classes"]}) == 12
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["error"] = "FAIL", type(error).__name__ + ": " + str(error)
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            if hasattr(model, "active"):
                write(model.active.folder / "views.json", model.active.views)
                model.active.restart()
            report["providerFailures"] = model.failures
            write(root / "proof.json", report)
            model.shutdown()

if __name__ == "__main__":
    main()
