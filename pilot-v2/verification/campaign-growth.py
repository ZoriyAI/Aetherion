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
verify_current_schema = endings["verify_current_schema"]
history_hash = endings["history_hash"]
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

SUBCLASSES = dict(BARBARIAN="BERSERKER", BARD="LORE", CLERIC="LIFE", DRUID="LAND", FIGHTER="CHAMPION",
                  MONK="OPEN_HAND", PALADIN="DEVOTION", RANGER="HUNTER", ROGUE="THIEF", SORCERER="DRACONIC",
                  WARLOCK="FIEND", WIZARD="EVOKER")


def third_projection(value, basis, modifier=2, bonus=0):
    """The extended third-level wire contract; old .15 omits third entirely."""
    fields = {"mode", "subclass", "evidence", "face", "gain", "basis", "fixedGain", "rollGains"}
    assert type(value) is dict and set(value) == fields, value
    assert value["basis"] == basis, value
    assert value["mode"] in {"WAIT", "LOCKED", "REVIEW", "CHOOSE", "EARNED"}, value
    assert value["subclass"] == SUBCLASSES[basis], value
    assert value["evidence"] is None or type(value["evidence"]) is str and value["evidence"], value
    assert (value["evidence"] is not None) == (value["mode"] in {"CHOOSE", "EARNED"}), value
    resilience = 3 if basis == "SORCERER" else 0
    die = DICE[basis]
    assert type(value["fixedGain"]) is int and value["fixedGain"] == max(1, die // 2 + 1 + modifier) + bonus + resilience, value
    rolls = value["rollGains"]
    assert type(rolls) is list and all(type(gain) is int for gain in rolls), value
    assert rolls == [max(1, face + modifier) + bonus + resilience for face in range(1, die + 1)], value
    face, gain = value["face"], value["gain"]
    if value["mode"] == "EARNED":
        assert face is None or type(face) is int and 1 <= face <= die, value
        assert type(gain) is int and gain == (value["fixedGain"] if face is None else rolls[face - 1]), value
    else:
        assert face is None and gain is None, value
    return value


def growth(p, mode, level=1):
    g = p.view.get("growth")
    assert g is not None, "ADR-0081 missing growth projection after sheet creation"
    basis = p.classes[p.view["seat"]]
    choices = {}
    if level == 2 and basis == "WIZARD":
        choices["scholarOptions"] = ["ARCANA", "HISTORY"]
    if level == 2 and basis == "BARD":
        # The Soldier background adds Athletics and Intimidation to these three class skills.
        choices["expertiseOptions"] = ["ARCANA", "ATHLETICS", "HISTORY", "INTIMIDATION", "PERCEPTION"]
    fields = {"level", "mode", "die", "modifier", "fixedGain", "evidence", "face", "gain"}
    # The historical cap probe also runs against the previous packaged server.
    if "rollGains" in g:
        fields.add("rollGains")
        assert g["rollGains"] == list(range(3, DICE[basis] + 3)) and all(type(n) is int for n in g["rollGains"])
    # The first award remains the top-level contract; L2+ may also expose the
    # independently earned third-level milestone. Reject every other new field.
    extra = {key for key in ("third", "fourth") if key in g and level >= (2 if key == "third" else 3)}
    assert set(g) == fields | set(choices) | extra, g
    if "third" in extra:
        third_projection(g["third"], basis)
    if "fourth" in extra:
        assert set(g["fourth"]) == {"mode", "evidence", "options", "gain", "face"}, g["fourth"]
    for key, options in choices.items():
        assert g[key] == options, (basis, key, g[key])
    die = DICE[basis]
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

def setup(home, folder, env, model, classes, *, names=("Мира", "Орен", "Лада", "Ян"), premise=None, selected_spells=None):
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
            sheet["spells"] = list((selected_spells or {}).get(basis, [p.view["spellOptions"][0]]))
            assert sheet["spells"] and all(spell in p.view["spellOptions"] for spell in sheet["spells"]), sheet["spells"]
        p.step("SHEET", **sheet)
        growth(p, "WAIT")
        p.reject("GROWTH", decision="REVIEW")
    p.seat("p1")
    return p

def advanced_resources(basis, resources, level):
    """Independent SRD L1-3 counter oracle; preserve spent stock and lazy absence."""
    assert level in (1, 2)
    def maxima(at):
        if basis == "PALADIN":
            return {"LAY_ON_HANDS": 5 * at}
        if basis == "BARBARIAN":
            return {"RAGE": 2 if at < 3 else 3}
        if basis == "BARD":
            # These retained SHEET fixtures have CHA 8, hence minimum one use.
            return {"BARDIC_INSPIRATION": 1}
        if basis == "MONK":
            return {"FOCUS": at} if at >= 2 else {}
        if basis == "FIGHTER":
            return {"SECOND_WIND": 2, **({"ACTION_SURGE": 1} if at >= 2 else {})}
        return {}
    previous, following = maxima(level), maxima(level + 1)
    result = copy.deepcopy(resources)
    for stock in result:
        pool = stock["pool"]
        if pool in following:
            assert stock["maximum"] == previous[pool], (basis, stock, previous)
            maximum = following[pool]
            stock.update(left=stock["left"] + maximum - stock["maximum"], maximum=maximum)
    for pool, maximum in following.items():
        if previous.get(pool) != maximum and not any(stock["pool"] == pool for stock in resources):
            result.append(dict(pool=pool, left=maximum, maximum=maximum))
    return result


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
                    availableHitDice=expected["availableHitDice"] + [g["die"]],
                    resources=advanced_resources(basis, expected["resources"], 1))
    for slot in expected["slots"]:
        slot["maximum"] = 2 if basis in ("PALADIN", "RANGER", "WARLOCK") else 3
        slot["shortRestRecovery"] = 2 if basis == "WARLOCK" else 0
    assert stored(p.folder)[1]["actors"][seat] == expected
    assert p.view["minute"] == before["minute"]
    p.reject("GROWTH", decision="ROLL")
    p.reject("GROWTH", decision="FIXED")
    return dict(seat=seat, basis=basis, decision=command["input"]["decision"], face=face, gain=gain, revision=p.view["revision"])

def history_snapshot(snapshot):
    # CampaignDelta.tree omits exactly these defaults for historic hash compatibility.
    tree = copy.deepcopy(snapshot)
    for key in "tacticalMind windResult mindResult parleyMind parleyMindRevision handsResult aftercare rageReceipt remarks growth finale services commissions placeHistory parleys journey market tacticalPlan pack replayGear party rally bardicOffer bardicResult bardicGrant actionTerm".split():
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

def history(p, awards, thirds=(), fourths=(), fifths=()):
    rows, final = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events
    assert len({r[0] for r in rows}) == 1 and len({r[1] for r in rows}) == 2
    assert [r[2] for r in rows] == list(range(1, len(rows) + 1))
    with database(p.folder) as db:
        verify_current_schema(db)
        assert db.execute("SELECT COUNT(*) FROM campaign_verbs WHERE verb='GROWTH'").fetchone() == (1,)
        assert len(db.execute("PRAGMA foreign_key_list(campaign_events)").fetchall()) == 3
        changes = db.execute("SELECT revision,delta FROM campaign_event_trail ORDER BY revision").fetchall()
    rebuilt, previous, old, third_receipts, fourth_receipts, fifth_receipts = {}, None, {}, {}, {}, {}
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
        for award in thirds:
            if award["revision"] == revision:
                receipt = {key: award[key] for key in ("face", "gain", "subclass")}
                assert award["seat"] not in third_receipts, "Repeated L3 receipt in expected history"
                assert rebuilt["growth"]["gains"][award["seat"]]["third"] == receipt
                third_receipts[award["seat"]] = receipt
        for award in fourths:
            if award["revision"] == revision:
                receipt = {key: award[key] for key in ("face", "gain", "abilities")}
                assert award["seat"] not in fourth_receipts, "Repeated L4 receipt"
                assert rebuilt["growth"]["gains"][award["seat"]]["fourth"] == receipt
                fourth_receipts[award["seat"]] = receipt
        for award in fifths:
            if award["revision"] == revision:
                receipt = {key: award[key] for key in ("face", "gain")}
                assert award["seat"] not in fifth_receipts, "Repeated L5 receipt"
                assert rebuilt["growth"]["gains"][award["seat"]]["fifth"] == receipt
                fifth_receipts[award["seat"]] = receipt
        for seat, gain in old.items():
            actual = copy.deepcopy(rebuilt["growth"]["gains"][seat])
            if "fifth" in actual:
                assert seat in fifth_receipts, "Unexpected L5 receipt before award"
                assert actual.pop("fifth") == fifth_receipts[seat], "L5 receipt changed during replay"
            else:
                assert seat not in fifth_receipts, "L5 receipt disappeared"
            if "fourth" in actual:
                assert seat in fourth_receipts, "Unexpected L4 receipt before award"
                assert actual.pop("fourth") == fourth_receipts[seat], "L4 receipt changed during replay"
            else:
                assert seat not in fourth_receipts, "L4 receipt disappeared"
            if "third" in actual:
                assert seat in third_receipts, "Unexpected L3 receipt before its award revision"
                assert actual.pop("third") == third_receipts[seat], "L3 receipt changed during replay"
            else:
                assert seat not in third_receipts, "L3 receipt disappeared during replay"
            assert actual == gain, "The L2 receipt changed during replay"
        previous = delta["to"]
    assert rebuilt == history_snapshot(final) and len(old) == len(p.classes)
    assert len(third_receipts) == len(thirds), "Expected L3 receipt revision missing from history"
    assert len(fourth_receipts) == len(fourths), "Expected L4 receipt missing"
    assert len(fifth_receipts) == len(fifths), "Expected L5 receipt missing"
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
