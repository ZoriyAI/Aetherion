#!/usr/bin/env python3
"""ADR-0079 SCRIPTED proof: python3 -B campaign-endings.py DIST NEW_OUTPUT.
Uses --campaign-stream, retained synthetic saves, read-only SQLite; no live AI,
browser, physical phone or human acceptance. JAVA_HOME must select the packaged JVM.
"""
import copy
import hashlib
import json
import os
import re
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path
bots = runpy.run_path(str(Path(__file__).with_name("campaign-table-bots.py")))
stored, database = bots["stored"], bots["shared"]["database"]


def verify_current_schema(db):
    # This check is for fresh campaigns. Upgrade tests pin their two historical versions separately.
    migrations = Path(__file__).resolve().parents[1] / "catalog-store/src/main/resources/db/migration"
    scripts = sorted(migrations.glob("V*__*.sql"), key=lambda p: int(p.name[1:].split("__")[0]))
    expected = [(n, str(n), path.name, 1) for n, path in enumerate(scripts, 1)]
    assert expected and all(s.startswith(f"V{n}__") for n, _, s, _ in expected), "Missing or out-of-order migrations"
    actual = db.execute(
        "SELECT installed_rank, version, script, success FROM flyway_schema_history ORDER BY installed_rank"
    ).fetchall()
    assert actual == expected, ("MIGRATION_HISTORY_DIFFERS", actual, expected)


def _canonical_objects(value):
    if isinstance(value, dict):
        # Kotlin String comparison orders UTF-16 code units. Array suffixes in
        # the event log are already ordered by the server, including real dice.
        return {key: _canonical_objects(value[key]) for key in sorted(value, key=lambda k: k.encode("utf-16-be"))}
    if isinstance(value, list):
        return [_canonical_objects(item) for item in value]
    return value


def _jackson_pair(match):
    pair = match.group().encode("utf-16-be").hex().upper()
    return "\\u" + pair[:4] + "\\u" + pair[4:]


def history_hash(tree):
    # Mirrors CampaignCanonicalJson.hash after applying edits to a new campaign.
    ordered = _canonical_objects(tree)
    sections = (
        "rally party pack training replayGear spells tacticalPlan market journey parleys placeHistory "
        "services commissions finale growth remarks tacticalMind windResult mindResult parleyMind "
        "parleyMindRevision handsResult aftercare bardicDice bardicOffer bardicResult bardicGrant actionTerm"
    )
    for key in sections.split():
        if key in ordered:
            ordered[key] = ordered.pop(key)
    encoded = json.dumps(ordered, ensure_ascii=False, separators=(",", ":"))
    # Jackson writeValueAsBytes escapes supplementary characters as two UTF-16 units.
    encoded = re.sub(r"[\U00010000-\U0010ffff]", _jackson_pair, encoded)
    return hashlib.sha256(encoded.encode()).hexdigest()


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

class Ending(bots["Table"]):
    def call(self, payload, expected=200):
        data = super().call(payload, expected)
        with (self.folder / "requests.jsonl").open("a", encoding="utf-8") as log:
            log.write(json.dumps(dict(request=payload, response=data), ensure_ascii=False) + "\n")
        return data

    def checkpoint(self, replay=None):
        self.restart()
        self.resume(replay)
        self.restarts += 1

def unchanged(p):
    state = stored(p.folder)[1]
    return state["actors"], state["minute"], state["base"]["story"], list(p.model.calls)

def projection(p, stage, signed, words):
    assert set(p.view) == {"revision", "seat", "phase", "finale"}, p.view
    assert p.view["phase"] == "PLAY"
    value = p.view["finale"]
    assert set(value) == {"stage", "heroes", "signed", "words", "memories", "place", "minute"}
    assert value["stage"] == stage and value["heroes"] == p.heroes
    assert value["signed"] == signed and all(type(seat) is str for seat in value["signed"])
    assert value["words"] == words, (stage, value["words"], words)
    assert value["place"] == p.place and value["minute"] == p.minute
    assert value["memories"], "The public free action must survive in the epilogue"
    for memory in value["memories"]:
        assert set(memory) == {"seat", "reply", "development"} and memory["seat"] in p.seats
        assert (memory["reply"], memory["development"]) in p.public_replies

def blocked(p):
    p.reject("CONTINUE")
    p.reject("SPEAK", line=dict(seat=p.view["seat"], kind="FREE", thread=None, words="Продолжаю путь."), confirmed=True)
    request = dict(gameId=p.response["gameId"], expected=p.view["revision"], seat=p.view["seat"], factPage=1)
    before = stored(p.folder), list(p.model.calls)
    assert p.call(request, 409) == dict(status=409, view=None)
    assert (stored(p.folder), p.model.calls) == before

def reveal(p):
    assert p.view == dict(revision=p.view["revision"], phase="HANDOFF", seat=p.view["seat"])
    p.checkpoint()
    p.reject("FINALE", decision="SIGN", words="")
    p.step("REVEAL")

def propose(p, reopen=False, words=None):
    before = unchanged(p)
    command = p.step("FINALE", decision="REOPEN" if reopen else "PROPOSE")
    projection(p, "REOPEN" if reopen else "CLOSE", [], words or [])
    p.checkpoint(command)
    assert unchanged(p) == before
    blocked(p)
    p.reject("FINALE", decision="SIGN")
    p.reject("FINALE", decision="SIGN", words="x\ny")
    p.reject("FINALE", decision="SIGN", words="😀" * 101)
    stale = dict(p.command("FINALE", decision="SIGN", words=""), expected=p.view["revision"] - 1)
    p.call(stale, 409)
    assert unchanged(p) == before

def vote(p, reopening=False, previous=None):
    before, start = unchanged(p), p.view["seat"]
    offset = p.seats.index(start)
    order = p.seats[offset:] + p.seats[:offset]
    signed, words = [], previous or []
    for index, seat in enumerate(order):
        assert p.view["seat"] == seat
        if reopening:
            p.reject("FINALE", decision="SIGN", words="Новая глава")
        text = "" if reopening or index == 0 else ("😀" * 100 if index == len(order) - 1 else seat + ": Сохраним память. A new horizon.")
        command = p.step("FINALE", decision="SIGN", words=text)
        p.resume(command)
        signed.append(seat)
        if not reopening:
            words = words + [dict(seat=seat, text=text)]
        if index + 1 < len(order):
            assert p.view["seat"] == order[index + 1]
            reveal(p)
            projection(p, "REOPEN" if reopening else "CLOSE", signed, words)
        elif reopening:
            assert p.view["seat"] == seat and p.view.get("finale") is None
            assert p.view["canFinish"] is True
        else:
            assert p.view["seat"] == seat
            projection(p, "CLOSED", signed, words)
    assert unchanged(p) == before, "Voting consumed world time/resources, rolls or model calls"
    return words, order

def decline(p, reopening=False, previous=None, closed_order=None):
    propose(p, reopening, previous)
    before = unchanged(p)
    if len(p.seats) > 1:
        p.step("FINALE", decision="SIGN", words="")
        reveal(p)
    seat = p.view["seat"]
    command = p.step("FINALE", decision="DECLINE")
    p.resume(command)
    assert p.view["seat"] == seat and unchanged(p) == before
    if reopening:
        projection(p, "CLOSED", closed_order, previous)
    else:
        assert p.view.get("finale") is None and p.view["canFinish"] is True

def history(p, closed):
    rows, final = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events
    assert len({row[0] for row in rows}) == 1 and len({row[1] for row in rows}) == 2
    assert [row[2] for row in rows] == list(range(1, len(rows) + 1))
    with database(p.folder) as db:
        verify_current_schema(db)
        assert db.execute("SELECT COUNT(*) FROM campaign_verbs WHERE verb='FINALE'").fetchone() == (1,)
        commands = db.execute("SELECT revision,seat,verb,input,delta FROM campaign_event_trail ORDER BY revision").fetchall()
        assert len(db.execute("PRAGMA foreign_key_list(campaign_events)").fetchall()) == 3
    state, old = {}, None
    for revision, seat, verb, inputs, encoded in commands:
        delta = json.loads(encoded)
        assert delta["format"] == 1 and delta["from"] == history_hash(state)
        for edit in delta["edits"]:
            parent = state
            for key in edit["path"][:-1]:
                parent = parent[key]
            key = edit["path"][-1]
            if "keep" in edit:
                parent[key] = parent[key][:edit["keep"]] + copy.deepcopy(edit["tail"])
            elif edit.get("absent"):
                parent.pop(key)
            else:
                parent[key] = copy.deepcopy(edit["value"])
        assert len(state["base"]["receipts"]) == revision and state["minute"] == delta["worldMinute"]
        if revision == closed[0]:
            old = copy.deepcopy(state["finale"])
        if verb == "FINALE":
            assert json.loads(inputs)["decision"] in {"PROPOSE", "SIGN", "DECLINE", "REOPEN"}
        assert delta["to"] == history_hash(state)
    assert old == closed[1], "The closed chapter cannot be reconstructed after reopening"
    assert state.get("finale") is None and final.get("finale") is None
    assert state["actors"] == final["actors"] and state["base"]["story"] == final["base"]["story"]
    return len(rows)

def setup(home, folder, env, model, count):
    folder.mkdir(mode=0o700)
    p = model.active = Ending(home, folder, env, model)
    p.handoffs, p.restarts = 0, 0
    p.seats = ["p" + str(i) for i in range(1, count + 1)]
    starter = p.seats[-1]
    p.heroes = [dict(seat=seat, name="Хранитель " + seat) for seat in p.seats]
    heroes = [dict(seat=h["seat"], character=h["name"], basis="FIGHTER", skin=None) for h in p.heroes]
    p.step("CREATE", seat=starter, starter=starter, heroes=heroes, premise=bots["PREMISE"])
    assert p.view["seat"] == starter
    p.step("ACCEPT")
    for seat in p.seats:
        p.seat(seat)
        p.step("SHEET", **bots["SHEET"])
    p.seat(starter)
    assert p.view.get("canFinish") is not True
    p.reject("FINALE", decision="PROPOSE")
    p.say("Где находится водомер?", "QUESTION")
    assert p.view.get("canFinish") is not True, "A private question cannot authorize a public ending"
    p.say("Рассматриваю отражения дождя на мостовой, ничего не перемещая.")
    assert p.view["canFinish"] is True, "ADR-0079 idle public action must enable canFinish"
    p.place, p.minute = p.view["world"]["place"], p.view["minute"]
    p.public_replies = {("Дождь стучит по мостовой.", "Прохожие укрывают инструменты.")}
    return p

def campaign(home, folder, env, model, count):
    p = setup(home, folder, env, model, count)
    starter = p.heroes[-1]["seat"]
    decline(p)
    propose(p)
    words, order = vote(p)
    closed = p.view["revision"], copy.deepcopy(stored(folder)[1]["finale"])
    p.checkpoint()
    projection(p, "CLOSED", order, words)
    blocked(p)
    decline(p, True, words, order)
    propose(p, True, words)
    vote(p, True, words)
    p.checkpoint()
    before = unchanged(p)
    command = p.step("CONTINUE")
    p.resume(command)
    assert unchanged(p) == before and p.view["world"]["place"] == p.place
    p.say("Иду своим путём вдоль мостовой, оставляя предложенные дела необязательными.")
    assert p.view["canFinish"] is True and p.view.get("finale") is None
    p.checkpoint()
    revisions = history(p, closed)
    p.restart()
    result = dict(status="PASS", seats=count, starter=starter, provider="SCRIPTED", playerController="SCRIPTED",
                  scope="PACKAGED_JVM_STREAM_SQLITE", revisions=revisions, restarts=p.restarts,
                  streamProcesses=p.process_count, closedRevision=closed[0], signed=order, words=words,
                  modelCalls=list(model.calls), sameWorldContinued=True, declinedCloseAndReopen=True,
                  limitation="No browser, physical phone, live AI or human acceptance")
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
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED", tables=[],
                  distribution=str(home), jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), bots["Provider"]) as model:
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-campaign-endings", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for count in (1, 2, 3, 4):
                model.calls = []
                report["tables"].append(campaign(home, root / ("seats-" + str(count)), env, model, count))
                write(root / "proof.json", report)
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
            report["providerFailures"] = model.failures
            write(root / "proof.json", report)
            model.shutdown()

if __name__ == "__main__":
    main()
