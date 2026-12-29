"""Synthetic provider and read-only assertions for campaign-action-surge.py."""
import copy
import io
import json
import runpy
from pathlib import Path

parley = runpy.run_path(str(Path(__file__).with_name("campaign-parley-mind.py")))
support = parley["support"]
wind, growth, stored, database, write, TEXT = (
    support[key] for key in ("wind", "growth", "stored", "database", "write", "TEXT"))


def campaign_text(locale):
    if locale == "RU":
        return copy.deepcopy(TEXT), support["DUEL_WORDS"]
    assert locale == "EN"
    text = copy.deepcopy(wind["SCENES"]["EN"])
    text.update(names=("Taisia",), premise="Glass bridges tremble outside a steppe city. I want to help the caravans cross safely.")
    text["architect"].update(personRole="Glassblower", place="Glassblower's yard", person="Darina", need="Protect the caravans",
                             opening="Darina examines a cracked arch beside the gates.", central="Inspect the arch",
                             side="Find a way around", pastAccount="The arch trembled in the strong wind last night.")
    text["scenes"] = (
        ("I compare the cracks in the arch with the glassblowers' marks.", "The glassblowers spot a dangerous crack.", "Darina closed the passage beneath the arch."),
        ("I show the caravans a safe route over firm ground.", "The caravans avoid the unstable arch.", "Every wagon reached the camp safely."),
    )
    text.update(rest="I rest for one hour while the yard is safe.",
                words="I ask Darina to let the families cross first.",
                question="Can I persuade Darina to change the crossing order?",
                success="Darina let the families cross first.", failure="Darina kept the original crossing order.")
    return text, "Darina, I challenge you to a friendly duel beside the empty gates."


class Provider(support["Provider"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        role = schema["name"]
        if role != "TACTIC" and not (role == "ACTIVITY" and self.server.dueling):
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append(role)
        try:
            context = json.loads(request["messages"][1]["content"])
            if role == "ACTIVITY":
                assert context["current"] == self.server.duel_words, "Unexpected duel declaration"
                assert "DUEL" in context["activities"], "Solo duel is not offered by the packaged server"
                answer = dict(kind="DUEL", reply="")
            else:
                battle = context["battle"]
                assert battle["next"] == "npc", "Synthetic provider must never choose the hero's action"
                order = "TRUCE" if self.server.finish else "END_TURN"
                assert order in battle["legal"], "Scripted NPC order unavailable"
                answer = dict(order=order)
            assert set(answer) == set(schema["schema"]["required"]) == set(schema["schema"]["properties"])
            assert all("enum" not in prop or answer[key] in prop["enum"] for key, prop in schema["schema"]["properties"].items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted Action Surge provider failed; see proof.json"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def state(p):
    return stored(p.folder)[1]


def stock(p, left):
    counters = [row for row in p.view["runtime"]["resources"] if row["pool"] == "ACTION_SURGE"]
    assert counters == [dict(pool="ACTION_SURGE", maximum=1, left=left)], "Missing/incorrect L2 Action Surge stock: " + repr(counters)


def pool(actor, name):
    rows = [row for row in actor["resources"] if row["pool"] == name]
    assert len(rows) == 1, (name, rows)
    return rows[0]["left"]


def decisions(snapshot):
    return snapshot["battle"]["decisions"]


def history(p):
    rows, snapshot = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events, "Event trail differs from accepted commands"
    return wind["verify_deltas"](p.folder, rows, snapshot)


def battle(p, order):
    assert order in p.view["battle"]["legal"], "Required battle order is unavailable: " + order
    before, calls = copy.deepcopy(state(p)), list(p.model.calls)
    command = p.step("BATTLE", order=order)
    after = state(p)
    added = decisions(after)[len(decisions(before)):]
    assert len(added) == 1 and added[0]["order"] == order, "Battle decision missing or duplicated"
    assert added[0]["rolls"] == [], "Action Surge/defense/turn ending unexpectedly rolled dice"
    assert p.model.calls == calls and after["minute"] == before["minute"], "Battle action called AI or changed world time"
    return command, before, after


def enter_duel(p):
    p.model.dueling = True
    try:
        p.say(p.model.duel_words)
    finally:
        p.model.dueling = False
    p.step("CONFIRM", speed=30)
    if p.view["battle"]["next"] == "npc":
        p.step("NPC_STEP")
    assert p.view["battle"]["next"] == "p1" and p.view["battle"]["canAct"] and not p.view["battle"]["reaction"]


def advance(p):
    # Keep the existing growth commands while taking authored prose from this campaign.
    for index, (words, reply, development) in enumerate(p.model.text["scenes"]):
        p.model.outcome = reply, development
        growth["scene"](p, words)
        if index == 0:
            p.step("GROWTH", decision="REVIEW")
            growth["growth"](p, "WAIT")
    p.checkpoint(p.step("GROWTH", decision="REVIEW"))
    growth["growth"](p, "CHOOSE")
    p.checkpoint(p.step("CONTINUE"))
    award = growth["choose"](p, 0)
    growth["growth"](p, "EARNED", 2)
    wind["resource"](p, 2)
    return award


def rejected(p):
    before, calls = stored(p.folder), list(p.model.calls)
    for inputs in ({"order": "ACTION_SURGE", "target": "npc"},
                   {"order": "ACTION_SURGE", "target": "p1"},
                   {"order": "ACTION_SURGE", "dice": []},
                   {"order": "ACTION_SURGE", "use": True}):
        p.reject("BATTLE", **inputs)
    stale = dict(p.command("BATTLE", order="ACTION_SURGE"), expected=p.view["revision"] - 1)
    p.call(stale, 409)
    assert stored(p.folder) == before and p.model.calls == calls, "Invalid surge command spent or mutated state"


def activate(p):
    stock(p, 1)
    rejected(p)
    command, before, after = battle(p, "ACTION_SURGE")
    expected = copy.deepcopy(before["actors"])
    assert not any(row["pool"] == "ACTION_SURGE" for row in expected["p1"]["resources"]), "Fresh stock was prematurely persisted"
    expected["p1"]["resources"].append(dict(pool="ACTION_SURGE", maximum=1, left=0))
    # Runtime pool ordering follows the server's enum order, not JSON list insertion order.
    for actors in (expected, after["actors"]):
        for actor in actors.values():
            actor["resources"] = sorted(actor["resources"], key=lambda row: row["pool"])
    assert after["actors"] == expected, "Surge spent normal/bonus/reaction, healed, or changed another actor field"
    assert p.view["battle"].get("surgeAction") is True and p.view["battle"]["next"] == "p1", "Additional action not retained on the hero turn"
    stock(p, 0)
    p.checkpoint(command)
    conflicting = dict(command, input=dict(order="DASH"))
    p.call(conflicting, 409)
    p.resume(command)
    p.checkpoint(p.step("CONTINUE"))
    assert p.view["battle"].get("surgeAction") is True, "CONTINUE/restart lost the additional action"
    p.reject("BATTLE", order="ACTION_SURGE")
    stock(p, 0)
    return command


def no_side_costs(before, after):
    for seat, old in before["actors"].items():
        new = after["actors"][seat]
        for key in ("currentHp", "maxHp", "tempHp", "death", "slots", "concentration", "availableHitDice"):
            assert new[key] == old[key], "Action changed unrelated actor field: " + key
        for name in ("BONUS_ACTION", "REACTION", "SECOND_WIND"):
            assert [r for r in new["resources"] if r["pool"] == name] == [r for r in old["resources"] if r["pool"] == name], "Action spent unrelated resource: " + name


def finish_and_rest(p):
    assert p.view["battle"]["next"] == "npc"
    p.reject("BATTLE", order="ACTION_SURGE")
    p.model.finish = True
    try:
        p.step("NPC_STEP")
    finally:
        p.model.finish = False
    assert p.view["battle"]["ended"] and p.view["battle"]["outcome"] == "TRUCE"
    assert "surgeAction" not in p.view["battle"]
    p.reject("BATTLE", order="ACTION_SURGE")
    p.model.resting = True
    minute = p.view["minute"]
    try:
        p.say(p.model.text["rest"])
    finally:
        p.model.resting = False
    p.step("CONFIRM")
    assert p.view["minute"] == minute + 60
    p.checkpoint(p.step("REST_FINISH"))
    stock(p, 1)
    return dict(shortRestRecoversAll=True, revision=p.view["revision"])
