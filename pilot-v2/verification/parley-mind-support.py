"""SCRIPTED fixtures and private read-only checks for campaign-parley-mind.py."""
import copy
import io
import json
import os
import runpy
import sqlite3
from pathlib import Path

wind = runpy.run_path(str(Path(__file__).with_name("campaign-second-wind.py")))
growth = wind["growth"]
stored, database, write = (wind[key] for key in ("stored", "database", "write"))
TEXT = copy.deepcopy(wind["SCENES"]["RU"])
TEXT.update(names=("Таисия",), premise="У степного города дрожат стеклянные мосты. Хочу помочь обозам пройти без потерь.")
TEXT["architect"].update(place="Двор стеклодува", person="Дарина", need="Защитить обозы",
                         opening="Дарина осматривает треснувшую арку у ворот.", central="Осмотреть арку",
                         side="Найти обход", pastAccount="Ночью арка задрожала от сильного ветра.")
TEXT["scenes"] = (
    ("Сверяю трещины арки с отметками стеклодувов.", "Стеклодувы замечают опасную трещину.", "Дарина закрыла проезд под аркой."),
    ("Показываю обозам безопасный путь по твёрдому грунту.", "Обозы обходят шаткую арку.", "Все повозки добрались до стоянки без потерь."),
)
DUEL_WORDS = "Дарина, вызываю тебя на дружеский поединок у пустых ворот."
PEACE_WORDS = "Дарина, предлагаю прекратить поединок и вместе защитить обозы от обрушения арки."
AGREEMENT = "Хорошо, прекращаю поединок ради безопасности обозов."
REFUSAL = "Нет, поединок продолжится, пока вопрос чести не решён."


class Provider(wind["Provider"]):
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
            answer = response(role, context)
            props = schema["schema"]["properties"]
            assert set(answer) == set(props) == set(schema["schema"]["required"]), "Unexpected provider schema"
            assert all("enum" not in prop or answer[key] in prop["enum"] for key, prop in props.items()), "Provider enum mismatch"
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted parley-mind provider failed; see proof.json providerFailures"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def state(p):
    return stored(p.folder)[1]


def hidden(p, *lines):
    public = json.dumps(p.response, ensure_ascii=False)
    assert all(line not in public for line in lines), "Unselected/private parley narration leaked to client"
    assert all(key not in public for key in ('"onAgreement"', '"onRefusal"')), "Private alternatives exposed as client fields"


def decisions(snapshot):
    return snapshot["battle"]["decisions"]


def history(p):
    rows, snapshot = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events, "Event log differs from accepted commands"
    with database(p.folder) as db:
        assert db.execute("SELECT version FROM flyway_schema_history WHERE success=1 ORDER BY installed_rank DESC LIMIT 1").fetchone() == ("14",), "Unexpected schema migration"
        assert db.execute("SELECT COUNT(*) FROM campaign_verbs WHERE verb='TACTICAL_MIND'").fetchone() == (1,), "External TACTICAL_MIND command missing"
        assert db.execute("SELECT COUNT(*) FROM campaign_verbs WHERE verb='INFLUENCE_MIND'").fetchone() == (0,), "Internal order exposed as external command"
    return wind["verify_deltas"](p.folder, rows, snapshot)


def response(role, context):
    if role == "ACTIVITY":
        assert context["current"] == DUEL_WORDS, "Unexpected duel declaration"
        assert "DUEL" in context["activities"], "Solo duel is not offered by the packaged server"
        answer = dict(kind="DUEL", reply="")
    elif "influence" in context:
        influence = context["influence"]
        assert influence["words"] == PEACE_WORDS and influence["person"] == "Дарина", "Influence recipient/words changed"
        assert influence["hero"] == "Таисия" and influence["ceasefire"] is True, "Influence author/peace changed"
        assert influence["place"] == "Двор стеклодува" and influence["need"] == "Защитить обозы", "Influence world changed"
        assert influence["previousFailures"] == [], "Fresh campaign unexpectedly contains a prior failed approach"
        answer = dict(reception="HESITANT", attitude="HOSTILE", skill="PERSUASION", repeat="NEW")
    elif "parleyVoice" in context:
        voice = context["parleyVoice"]
        assert voice == dict(replyByResident="Дарина", place="Двор стеклодува", ceasefire=True,
                             quoteFromHero=dict(author="Таисия", words=PEACE_WORDS), approach="PERSUASION"), "Private assessment leaked to voice context"
        answer = dict(onAgreement=AGREEMENT, onRefusal=REFUSAL)
    else:
        battle = context["battle"]
        if battle["next"] == "npc":
            assert "END_TURN" in battle["legal"], "NPC cannot end its turn"
            answer = dict(order="END_TURN")
        else:
            assert context["current"]["words"] == PEACE_WORDS, "Unexpected tactical player declaration"
            assert battle["canAct"] and not battle["reaction"], "Influence proposed outside the hero action"
            assert context["influenceTargets"]["PEACE:resident:opening"] == dict(person="Дарина", need="Защитить обозы")
            answer = dict(order="PEACE:resident:opening")
    return answer


def prepare_parley(p):
    p.model.dueling = True
    try:
        p.say(DUEL_WORDS)
    finally:
        p.model.dueling = False
    p.step("CONFIRM", speed=30)
    if p.view["battle"]["next"] == "npc":
        p.step("NPC_STEP")
    battle = copy.deepcopy(p.view["battle"])
    assert battle["next"] == "p1" and battle["canAct"] and not battle["ended"], "No living hero action for Influence"
    before = copy.deepcopy(state(p))
    calls = list(p.model.calls)
    # Preserve the real pre-speech state for optional live provider comparisons.
    with database(p.folder) as source, sqlite3.connect(p.folder / "before-parley.sqlite") as target:
        source.backup(target)
    offered = p.say(PEACE_WORDS)
    assert p.model.calls == calls + ["TACTIC"], "Proposal unexpectedly assessed or rolled Influence"
    assert p.view["parley"] == dict(kind="INFLUENCE", person="Дарина", words=PEACE_WORDS, ceasefire=True)
    assert state(p)["actors"] == before["actors"] and state(p)["battle"] == before["battle"], "Proposal spent or rolled before CONFIRM"
    p.checkpoint(offered)
    hidden(p, AGREEMENT, REFUSAL)
    return before, calls


def natural_success(p, confirmed, dice):
    assert min(dice) - 1 >= 15, "A real failed L2 Fighter Influence did not open parleyMind"
    assert p.view["battle"]["ended"] and p.view["battle"]["outcome"] == "TRUCE", "Successful peace did not finish the duel"
    assert AGREEMENT in p.view["answer"]["reply"], "Successful Influence omitted the accepted reply"
    hidden(p, REFUSAL)
    p.checkpoint(confirmed)
    return None, dict(dice=dice, total=min(dice) - 1, outcome="NATURAL_SUCCESS")


def reject_pending(p, use):
    before, calls = copy.deepcopy(state(p)), list(p.model.calls)
    for inputs in ({}, {"use": 1}, {"use": "true"}, {"use": None}, {"use": True, "dice": [10]},
                   {"use": True, "person": "Чужой"}, {"use": True, "onAgreement": AGREEMENT}):
        p.reject("TACTICAL_MIND", **inputs)
    for verb, inputs in (("CONFIRM", {}), ("CANCEL", {}), ("SECOND_WIND", {}),
                         ("BATTLE", {"order": "END_TURN"}), ("INFLUENCE_MIND", {"use": True})):
        p.reject(verb, **inputs)
    stale = dict(p.command("TACTICAL_MIND", use=use), expected=p.view["revision"] - 1)
    p.call(stale, 409)
    assert state(p) == before and p.model.calls == calls, "Rejected input mutated pending state"
    return before, calls


def resolved_roll(before, after, result, use, mind):
    if use:
        assert set(result) == {"face", "total", "dc", "spent"} and type(result["face"]) is int and 1 <= result["face"] <= 10, "Invalid Tactical Mind result"
        assert result["total"] == mind["total"] + result["face"] and result["dc"] == mind["dc"], "Tactical Mind changed original DC/total"
        assert result["spent"] is (result["total"] >= mind["dc"]), "Second Wind charge does not follow final success"
        added = decisions(after)[len(decisions(before)):]
        assert len(added) == 1 and added[0]["order"] == "INFLUENCE_MIND", "Missing single internal Influence Mind order"
        assert added[0]["rolls"] == [dict(sides=10, result=result["face"])], "Tactical Mind did not persist exactly its one d10"
        total, spent = result["total"], result["spent"]
    else:
        assert result is None and decisions(after) == decisions(before), "Declining Tactical Mind sampled or appended a roll"
        total, spent = mind["total"], False
    return total, spent


def environment(port):
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
    env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(port),
               AETHERION_AI_MODEL="scripted-parley-mind", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
    return env


def expected_actors(before, spent):
    expected = copy.deepcopy(before["actors"])
    if spent:
        pools = expected["p1"]["resources"]
        counter = next((r for r in pools if r["pool"] == "SECOND_WIND"), None)
        if counter is None:
            pools.append(dict(pool="SECOND_WIND", left=1, maximum=2))
        else:
            counter["left"] -= 1
    return expected
