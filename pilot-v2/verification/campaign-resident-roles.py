#!/usr/bin/env python3
"""SCRIPTED resident-role proof: python3 -B campaign-resident-roles.py DIST NEW_OUTPUT.
Uses existing Table helpers, real packaged JVM stream and retained isolated SQLite.
No live AI, browser, physical phone or human acceptance. Never deletes artifacts.
"""
import copy
import hashlib
import json
import os
import runpy
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

bots = runpy.run_path(str(Path(__file__).with_name("campaign-table-bots.py")))
stored = bots["stored"]
IDS = ("resident:opening", "resident:second", "resident:third")
ROLE_FIELDS = ("personRole", "secondRole", "thirdRole")
CASES = (
    dict(key="different-jobs", place="Двор звёздной башни", names=("Теон", "Веста", "Лукар"),
         roles=("стекольщик", "переплётчица", "садовник"), seats=1),
    dict(key="two-at-table", place="Причал в тумане", names=("Верн", "Нида", "Ярин"),
         roles=("паромщик", "смотрительница маяка", "ткач"), seats=2),
    dict(key="same-jobs", place="Площадка песчаной гавани", names=("Ирса", "Невен", "Эсса"),
         roles=("картограф", "картограф", "гончар"), seats=4, quoteWords=True),
    dict(key="missing-roles-regeneration", place="Галерея горного архива", names=("Астэр", "Орина", "Левий"),
         roles=("переписчик", "садовница", "каменщик"), seats=3, omitFirstRoles=True),
)


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def scene(reply, development):
    return dict(kind="SCENE", reply=reply, development=development)


def people(rows, case):
    assert len(rows) == 3, ("RESIDENT_COUNT", rows)
    assert [row["person"] for row in rows] == list(case["names"]), "RESIDENT_ORDER"
    assert [(row["id"], row["person"], row["role"]) for row in rows] == list(
        zip(IDS, case["names"], case["roles"])), "RESIDENT_ROLE_IDENTITY"
    assert len({row["need"] for row in rows}) == 3, "NEEDS_MERGED"


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            schema = request["response_format"]["json_schema"]
            role = schema["name"]
            context = json.loads(request["messages"][1]["content"])
            self.server.calls.append(role)
            case = self.server.case
            omit_roles = False
            if role == "ARCHITECT":
                assert context["residentRoles"] is True, "RESIDENT_ROLE_MARKER"
                self.server.architect_count += 1
                omit_roles = case.get("omitFirstRoles", False) and self.server.architect_count == 1
                answer = dict(place=case["place"], person=case["names"][0], need="Сверить цвета образцов",
                              opening="На столе стоят три закрытых футляра.", central="Осмотреть башенную галерею",
                              side="Сравнить рисунки на чашах", secondPerson=case["names"][1],
                              secondNeed="Вернуть владельцу красную ленту", thirdPerson=case["names"][2],
                              thirdNeed="Сберечь рассаду от ветра", pastWitness="OPENING", pastHours="12",
                              pastAccount="Вечером футляры оставались закрытыми.")
                assert set(ROLE_FIELDS) <= set(schema["schema"]["properties"]), "MISSING_ROLE_SCHEMA"
                if not omit_roles:
                    answer.update(zip(ROLE_FIELDS, case["roles"]))
                else:
                    assert not set(ROLE_FIELDS).intersection(answer), "ROLELESS_RESPONSE_HAS_ROLES"
                self.server.architect_answers.append(copy.deepcopy(answer))
            elif role == "ACTIVITY":
                assert context["current"] == self.server.words, "ACTIVITY_WORDS"
                people(context["people"], case)
                answer = dict(kind="NONE", reply="")
            elif role == "ACCOUNT_REVIEW":
                answer = bots["witness_source"](context, schema, self.server.words)
            else:
                assert role == "GM", ("UNEXPECTED_ROLE", role)
                people(context["people"], case)
                assert context["current"]["words"] == self.server.words, "GM_WORDS"
                assert not context.get("worldResponseOnly"), "UNEXPECTED_NARRATION_REPAIR"
                if self.server.verify_continuity:
                    recent = context["recent"]
                    assert any(row["gm"] == self.server.invitation for row in recent), "ORIGINAL_NPC_TERMS_LOST"
                    matches = [row for row in recent if row["hero"] == self.server.condition_line]
                    assert len(matches) == 1, "ORIGINAL_CONDITIONAL_AUTHOR_OR_TERMS_LOST"
                    assert matches[0]["gm"] == self.server.condition_answer, "CONDITIONAL_OUTCOME_CHANGED"
                    self.server.continuity_checks += 1
                self.server.contexts.append(copy.deepcopy(context))
                answer = self.server.answer
                if self.server.verify_continuity:
                    invitation = next(row for row in recent if row["gm"] == self.server.invitation)
                    selected = matches[0]["wordsKey"] if case.get("quoteWords") else invitation["replyKey"]
                    assert selected in schema["schema"]["properties"]["kind"]["enum"]
                    answer = dict(kind=selected, reply="Это был безусловный отказ.", development="")
            props = schema["schema"]["properties"]
            assert set(answer) <= set(props), ("UNSUPPORTED_RESPONSE_FIELDS", role)
            missing = set(schema["schema"]["required"]) - set(answer)
            assert not missing or role == "ARCHITECT" and omit_roles and missing <= set(ROLE_FIELDS), (
                "REQUIRED_RESPONSE_FIELDS", role, sorted(missing))
            assert all("enum" not in props[k] or value in props[k]["enum"] for k, value in answer.items()), "SCHEMA_ENUM"
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"SCRIPTED resident-role provider rejected unexpected input"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def speak(p, words, answer, kind="FREE", continuity=False):
    p.model.words, p.model.answer = words, answer
    p.model.verify_continuity = continuity
    start = len(p.model.calls)
    command = p.say(words, kind)
    assert p.view["answer"] == answer, "NARRATION_CHANGED"
    expected = ["ACTIVITY", "GM"] if kind == "FREE" else ["GM"]
    assert p.model.calls[start:] == expected, ("CALL_SEQUENCE", p.model.calls[start:])
    p.resume(command)
    people(p.view["people"], p.model.case)
    assert not p.model.failures, p.model.failures
    return command


def campaign(home, folder, env, model, case):
    folder.mkdir(mode=0o700)
    model.case, model.calls, model.contexts = case, [], []
    model.continuity_checks, model.verify_continuity, model.architect_count = 0, False, 0
    p = model.active = bots["Table"](home, folder, env, model)
    p.handoffs = 0
    heroes = [dict(seat=f"p{i + 1}", character=name, basis="FIGHTER", skin=None)
              for i, name in enumerate(("Алира", "Дэнар", "Роника", "Фарим")[:case["seats"]])]
    premise = f"Мы исследуем место «{case['place']}», беседуем с жителями и сами выбираем, принимать ли приглашения."
    p.step("CREATE", starter="p1", heroes=heroes, premise=premise)
    people(p.view["people"], case)
    assert model.architect_count == (2 if case.get("omitFirstRoles") else 1), "ROLE_REGENERATION_COUNT"
    p.step("ACCEPT")
    for hero in heroes:
        p.seat(hero["seat"])
        p.step("SHEET", backgroundGold=True, **bots["SHEET"])
    actor = heroes[-1]["seat"]
    p.seat(actor)
    host = case["names"][1]
    model.invitation = scene(f'{host} говорит: «Приходи к восточной арке после заката, если принесёшь синюю ленту».',
                             "Приглашение остаётся открытым; решения героя ещё нет.")
    speak(p, f"{host}, какое у тебя приглашение?", model.invitation)
    terms = f"{host}, я приду к восточной арке после заката, если найду синюю ленту. Пока это условное согласие."
    if case.get("quoteWords"):
        terms += " Готов предложить 5 зм за помощь."
    model.condition_line = dict(seat=actor, kind="FREE", thread=None, words=terms)
    model.condition_answer = scene(f"{host} кивает в ответ.", "Условия встречи остаются прежними.")
    last = speak(p, terms, model.condition_answer)
    before, saved = stored(folder)
    assert saved["base"]["story"]["history"][-1] == dict(hero=model.condition_line, gm=model.condition_answer)
    p.restart()
    p.resume(last)
    people(p.view["people"], case)
    continued = p.step("CONTINUE")
    p.resume(continued)
    rows, after = stored(folder)
    assert after["market"] is not None
    assert rows[:-1] == before and len({row[1] for row in rows}) == 2, "SECOND_SESSION_NOT_CREATED"
    assert after["base"]["story"]["history"] == saved["base"]["story"]["history"], "HISTORY_CHANGED_ON_CONTINUE"
    people(p.view["people"], case)
    answer = dict(kind="ANSWER", reply=model.invitation["reply"], development="")
    question = "Напомни точные слова приглашения, сохраняя все условия."
    if case.get("quoteWords"):
        question = "Что именно я предложил за помощь?"
        answer["reply"] = f'{heroes[-1]["character"]} — «{terms}»'
    speak(p, question, answer,
          "QUESTION", continuity=True)
    p.restart()
    p.resume()
    people(p.view["people"], case)
    p.restart()
    rows, final = stored(folder)
    assert [row[2:6] for row in rows] == p.events, "EVENT_RECEIPTS_DIFFER"
    assert final["base"]["story"]["history"] == after["base"]["story"]["history"], "PRIVATE_QUESTION_CHANGED_HISTORY"
    assert final["market"] == after["market"]
    assert model.continuity_checks == 1 and p.process_count >= 3, "RESTART_PROOF_MISSING"
    write(folder / "contexts.json", model.contexts)
    result = dict(status="PASS", case=case, sessions=2, streamProcesses=p.process_count,
                  revisions=len(rows), gameId=rows[0][0], modelCalls=model.calls,
                  publicAndModelRoles=True, missingRoleFieldsRegenerated=case.get("omitFirstRoles", False),
                  exactOriginalAuthorAndConditionalTerms=True,
                  receiptReplay=True, sqliteIntegrity=True)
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
                  scope="PACKAGED_JVM_STREAM_SQLITE", limitation="No live AI, browser, phone or human acceptance",
                  distribution=str(home), jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                                                for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.calls, model.failures, model.architect_answers = [], [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-resident-roles", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for case in CASES:
                report["tables"].append(campaign(home, root / case["key"], env, model, case))
                write(root / "proof.json", report)
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["error"] = "FAIL", type(error).__name__ + ": " + str(error)
            raise
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            report["providerFailures"] = model.failures
            report["architectResponses"] = model.architect_answers
            write(root / "proof.json", report)
            model.shutdown()


if __name__ == "__main__":
    main()
