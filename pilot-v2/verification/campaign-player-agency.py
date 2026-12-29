#!/usr/bin/env python3
"""SCRIPTED player-agency proof against the real packaged JVM and SQLite.
Usage: JAVA_HOME=... python3 -B campaign-player-agency.py DIST NEW_OUTPUT
Uses existing table/growth helpers; standard library only, retained synthetic saves.
No live AI, browser, physical phone or human acceptance. Never deletes files.
"""
import copy
import hashlib
import json
import os
import runpy
import sys
import threading
from collections import deque
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

growth = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))
bots, stored, database, write = (growth[key] for key in ("bots", "stored", "database", "write"))
PREMISE = "Обсерватория в сухой пустыне готовится к затмению. Мы хотим узнать историю её линз без обязательного задания."
WORDS = {"RU": "Рассматриваю узор на стене, ничего не перемещая.",
         "EN": "I examine the pattern on the wall without moving anything."}


def narration(reply, development):
    return dict(kind="SCENE", reply=reply, development=development)


def legal(hero, locale):
    if locale == "RU":
        return narration(f"Мастер зовёт {hero} к окну.", f"Смотритель говорит: «{hero}, посмотри на линзу».")
    return narration(f"The keeper calls {hero} to the window.", f"The keeper says: “{hero}, hello.”")


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        self.server.calls.append("UNPARSED")
        try:
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            schema = request["response_format"]["json_schema"]
            role = schema["name"]
            self.server.calls[-1] = role
            context = json.loads(request["messages"][1]["content"])
            if role == "ARCHITECT":
                answer = dict(personRole='Смотритель обсерватории', secondRole="", thirdRole="",
                              place="Зал линз", person="Смотритель", need="Осмотреть затвор",
                              opening="Лунный свет ложится на старую линзу.", central="Сверить карту звёзд",
                              side="Узнать историю купола", secondPerson="", secondNeed="",
                              thirdPerson="", thirdNeed="", pastWitness="OPENING", pastHours="12",
                              pastAccount="Затвор оставался открытым весь вечер.")
            elif role == "ACTIVITY":
                answer = dict(kind="NONE", reply="")
            else:
                assert role == "GM", "UNEXPECTED_ROLE"
                assert self.server.queue, "EXTRA_GM_CALL"
                if self.server.context is None:
                    assert not context.get("worldResponseOnly"), "PREMATURE_CORRECTION"
                    assert context["current"]["words"] == self.server.words, "CURRENT_WORDS_CHANGED"
                    self.server.context = copy.deepcopy(context)
                else:
                    first = self.server.context
                    expected = {key: value for key, value in first.items() if key not in ("group", "recent")}
                    if first["recent"]:
                        expected["recent"] = first["recent"]
                    expected["premise"] = first["group"]["premise"]
                    expected["consequences"] = [row["gm"]["development"] for row in first["recent"]]
                    expected["worldResponseOnly"] = True
                    expected["narrationIssue"] = "HERO_ACTION"
                    assert context == expected, "CORRECTION_CONTEXT_CHANGED"
                    self.server.corrections += 1
                answer = self.server.queue.popleft()
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"]), "SCHEMA_FIELDS"
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items()), "SCHEMA_ENUM"
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__)
            body = b"Synthetic agency provider rejected an unexpected request"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def plan(model, words, *answers):
    assert not model.queue, "UNUSED_PROVIDER_ANSWER"
    model.words, model.queue, model.context = words, deque(answers), None
    model.corrections = 0
    return len(model.calls)


def evidence(p, start, expected, corrections):
    assert p.model.calls[start:] == expected, "UNEXPECTED_MODEL_CALLS"
    assert p.model.corrections == corrections and not p.model.queue, "WRONG_CORRECTION_COUNT"
    assert not p.model.failures, "PROVIDER_FAILURE"


def history(p):
    rows, final = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events, "EVENT_RECEIPTS_DIFFER"
    return verify_deltas(p.folder, rows, final)


def verify_deltas(folder, rows, final):
    assert [row[2] for row in rows] == list(range(1, len(rows) + 1)), "REVISION_GAP"
    assert len(final["base"]["receipts"]) == len(rows), "RECEIPT_COUNT"
    with database(folder) as db:
        changes = db.execute("SELECT delta FROM campaign_event_trail ORDER BY revision").fetchall()
    rebuilt = {}
    for (encoded,) in changes:
        delta = json.loads(encoded)
        assert delta["from"] == growth["history_hash"](rebuilt), "DELTA_SOURCE_HASH"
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
        assert delta["to"] == growth["history_hash"](rebuilt), "DELTA_RESULT_HASH"
    assert rebuilt == growth["history_snapshot"](final), "REBUILT_SAVE_DIFFERS"
    return len(rows)


def setup(home, folder, env, model, count):
    folder.mkdir(mode=0o700)
    p = model.active = bots["Table"](home, folder, env, model)
    p.handoffs = 0
    p.seats = ["p" + str(i + 1) for i in range(count)]
    p.names = dict(zip(p.seats, ("Астра", "Neris", "Иней", "Talven")))
    heroes = [dict(seat=seat, character=p.names[seat], basis="FIGHTER", skin=None) for seat in p.seats]
    p.step("CREATE", starter="p1", heroes=heroes, premise=PREMISE)
    p.step("ACCEPT")
    for seat in p.seats:
        p.seat(seat)
        p.step("SHEET", **bots["SHEET"])
    return p


def replacement(p, target, locale, field):
    hero = p.names[target]
    action = f"{hero} берёт линзу и уходит." if locale == "RU" else f"{hero} takes the lens and leaves."
    invalid = narration("Смотритель ждёт.", "Песок шуршит.")
    invalid[field] = action
    answer = legal(hero, locale)
    before = stored(p.folder)[1]["base"]["story"]["history"]
    start = plan(p.model, WORDS[locale], invalid, answer)
    command = p.say(WORDS[locale])
    assert p.view["answer"] == answer, "INVENTED_HERO_ACTION_ACCEPTED"
    evidence(p, start, ["ACTIVITY", "GM", "GM"], 1)
    after = stored(p.folder)[1]["base"]["story"]["history"]
    assert after[:-1] == before and after[-1]["gm"] == answer, "INVALID_HISTORY"
    p.resume(command)
    return dict(active=p.view["seat"], target=target, locale=locale, field=field)


def rejection(p):
    hero = p.names[p.seats[-1]]
    before = stored(p.folder)
    start = plan(p.model, WORDS["RU"], narration(f"{hero} берёт линзу.", "Тихо."),
                 narration("The keeper waits.", f"{hero} leaves the observatory."))
    command = p.command("SPEAK", line=dict(seat=p.view["seat"], kind="FREE", thread=None, words=WORDS["RU"]), confirmed=True)
    assert p.call(command, 503) == dict(status=503, view=None)
    evidence(p, start, ["ACTIVITY", "GM", "GM"], 1)
    assert stored(p.folder) == before, "REJECTED_SCENE_CHANGED_SAVE"
    p.restart()
    p.resume()
    assert stored(p.folder) == before, "REJECTED_SCENE_CHANGED_ON_RESTART"
    answer = legal(hero, "RU")
    start = plan(p.model, WORDS["RU"], answer)
    accepted = p.say(WORDS["RU"])
    assert accepted == command and p.view["answer"] == answer, "LEGITIMATE_RETRY_CHANGED"
    evidence(p, start, ["ACTIVITY", "GM"], 0)
    p.restart()
    p.resume(accepted)
    assert stored(p.folder)[1]["base"]["story"]["history"][-1]["gm"] == answer


def campaign(home, folder, env, model, count):
    model.calls = []
    p = setup(home, folder, env, model, count)
    cases = []
    for seat in p.seats:
        p.seat(seat)
        for locale in ("RU", "EN"):
            for field in ("reply", "development"):
                target = seat if field == "reply" else p.seats[(p.seats.index(seat) + 1) % count]
                cases.append(replacement(p, target, locale, field))
    rejection(p)
    for locale in ("RU", "EN"):
        answer = legal(p.names[p.seats[0]], locale)
        start = plan(model, WORDS[locale], answer)
        command = p.say(WORDS[locale])
        assert p.view["answer"] == answer, "LEGAL_NPC_DIALOGUE_REJECTED"
        evidence(p, start, ["ACTIVITY", "GM"], 0)
        p.resume(command)
    p.restart()
    p.resume(command)
    revisions = history(p)
    p.restart()
    result = dict(status="PASS", seats=count, correctedCases=cases, revisions=revisions,
                  handoffs=p.handoffs, streamProcesses=p.process_count, modelCalls=list(model.calls),
                  atomicRepeatedRejection=True, exactRetry=True, restartAndReceiptReplay=True,
                  legalVocativeAndObjectMentions=True, deltaReconstruction=True)
    write(folder / "proof.json", result)
    print(json.dumps(result), flush=True)
    return result


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + "Assertions must be enabled.")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED", tables=[],
                  scope="PACKAGED_JVM_STREAM_SQLITE", limitation="No live AI, browser, phone or human acceptance",
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.calls, model.failures, model.queue = [], [], deque()
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-player-agency", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for count in (1, 2, 3, 4):
                report["tables"].append(campaign(home, root / f"seats-{count}", env, model, count))
                write(root / "proof.json", report)
            assert not model.failures, "PROVIDER_FAILURE"
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["errorType"] = "FAIL", type(error).__name__
            raise
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            report["providerFailures"] = model.failures
            write(root / "proof.json", report)
            model.shutdown()


if __name__ == "__main__":
    main()
