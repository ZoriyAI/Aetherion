#!/usr/bin/env python3
"""SCRIPTED dialogue regression: python3 -B campaign-dialogue.py DIST NEW_OUTPUT.
Real packaged JVM stream, isolated retained SQLite, 1–4 seats and three evenings.
No live AI, browser, physical phone or human acceptance. Never deletes artifacts.
"""
import copy
import hashlib
import json
import os
import runpy
import sqlite3
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
bots = runpy.run_path(str(Path(__file__).with_name("campaign-table-bots.py")))
stored, database = bots["stored"], bots["shared"]["database"]
witness_source = bots["witness_source"]
KEY = "Хризолитовый переплёт"
PRIVATE = ("Секретный водоворот", "Закрытая фиолетовая пометка")
CUE = f"Показываю условный знак «{KEY.upper()}» и обращаюсь к смотрителю за продолжением разговора."
SCENES = [
    ("Спрашиваю, почему гудит труба.", "Смотритель объясняет устройство свистка.", "Воздух выходит через боковое отверстие."),
    ("Предлагаю обсудить часы открытия.", "Переписчик называет утренний час.", "Табличка расписания доступна у двери."),
    ("Уточняю, кому мешает свет лампы.", "Стекольщик просит повернуть заслонку.", "На столе видна тень от заслонки."),
    ("Интересуюсь рисунком на чашке.", "Гончар объясняет форму завитка.", "Рядом лежит образец гладкой глазури."),
    ("Обсуждаю скрип верхней ступени.", "Плотник указывает на сухой шов.", "Под ступенью различима деревянная прокладка."),
    ("Прошу пояснить цвет ткани.", "Красильщица рассказывает о местном растении.", "В её корзине виден высушенный стебель."),
    ("Предлагаю изменить высоту вывески.", "Хозяин лавки просит оставить обзор окна.", "На стене заметны прежние крепления."),
    ("Сравниваю размеры двух форм.", "Пекарь объясняет разницу в весе теста.", "На полке стоят две пустые формы."),
    ("Уточняю значение линии на мерке.", "Мастер показывает край деления.", "Изношенная риска остаётся различимой."),
    ("Обсуждаю выбор бумаги для записей.", "Переписчик предлагает плотный лист.", "Край листа выдерживает каплю воды."),
    ("Спрашиваю о стуке соседнего колеса.", "Возчик называет ослабленную спицу.", "Спица отмечена короткой красной нитью."),
    ("Предлагаю сравнить звучание колокольчиков.", "Литейщик различает высокий тон.", "На прилавке видны три подвеса."),
    ("Прошу показать способ вязки сетки.", "Рыбак указывает на двойную петлю.", "У края образца заметен свободный конец."),
    ("Интересуюсь сортировкой семян.", "Садовница объясняет размер ячеек.", "Мелкие семена лежат в отдельном лотке."),
    ("Обсуждаю устройство вентиляции.", "Рабочий показывает направление тяги.", "Лента над решёткой отклоняется наружу."),
    ("Сравниваю форму ручек кувшинов.", "Гончар объясняет удобство широкого захвата.", "Один кувшин остаётся на испытательном столе."),
    ("Уточняю назначение железного кольца.", "Кузнец называет его частью петли.", "Рядом лежит подходящий стержень."),
    ("Предлагаю обсудить ширину прохода.", "Укладчик показывает границы настила.", "По краям видны две линии мела."),
    ("Спрашиваю о запахе трав в мешке.", "Травница различает сухую мяту.", "Мешок раскрыт только с одной стороны."),
    ("Интересуюсь ремонтом ставни.", "Столяр описывает замену нижней планки.", "На верстаке лежит отмеренная заготовка."),
    ("Обсуждаю способ хранения кистей.", "Художник показывает сухой держатель.", "Щетина соседних кистей не соприкасается."),
    ("Уточняю маршрут доставки молока.", "Возчик называет ближайший переулок.", "На доске видна схема короткого объезда."),
    ("Спрашиваю, зачем натянут шнур у окна.", "Смотритель объясняет измерение тени.", "На подоконнике различим полуденный штрих."),
]
def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
def scene(reply, development):
    return dict(kind="SCENE", reply=reply, development=development)
def account_clip(position, outcome):
    return dict(position=position, reply=outcome["reply"], development=outcome["development"])

def assert_account_review(context, schema, words, accounts):
    assert context == dict(current=words, accounts=accounts), "ACCOUNT_REVIEW_EXACT_INPUT"
    assert 2 <= len(accounts) <= 3, "ACCOUNT_REVIEW_COUNT"
    positions = [str(row["position"]) for row in accounts]
    assert positions == list(dict.fromkeys(positions)) and [int(p) for p in positions] == sorted(map(int, positions)), "ACCOUNT_REVIEW_ORDER"
    shape = schema["schema"]
    assert schema["name"] == "ACCOUNT_REVIEW" and schema["strict"] is True, "ACCOUNT_REVIEW_FORMAT"
    assert shape["type"] == "object" and shape["additionalProperties"] is False, "ACCOUNT_REVIEW_CLOSED_SCHEMA"
    assert list(shape["properties"]) == positions + ["purpose"] == shape["required"], "ACCOUNT_REVIEW_DYNAMIC_KEYS"
    assert shape["properties"]["purpose"] == dict(type="string", enum=["RESUME", "NEW"])
    for position in positions:
        prop = shape["properties"][position]
        assert prop["type"] == "string" and set(prop["enum"]) == {"SET", "CANCEL", "REPORT", "OTHER"}, "ACCOUNT_REVIEW_STATUS_SCHEMA"

def assert_account_scope(context, schema, words):
    assert context == dict(current=words, scopeOnly=True) and context["scopeOnly"] is True, "ACCOUNT_SCOPE_EXACT_INPUT"
    assert schema["name"] == "ACCOUNT_REVIEW" and schema["strict"] is True, "ACCOUNT_SCOPE_FORMAT"
    assert schema["schema"] == dict(type="object", properties=dict(scope=dict(type="string", enum=["PLAY", "WORDS", "OFFER"])),
                                    required=["scope"], additionalProperties=False), "ACCOUNT_SCOPE_CLOSED_SCHEMA"

def assert_account_focus(context, accounts, selected):
    assert context["accountFocus"] == dict(status="SET", **selected), "WRONG_ACCOUNT_FOCUS"
    assert "relatedOutcomes" not in context["continuity"], "DUPLICATE_ACCOUNT_PROMPT"
    assert selected["position"] not in [row["position"] for row in context["continuity"]["evidence"]], "DUPLICATE_SELECTED_EVIDENCE"
    blocked = [row for row in accounts if row != selected]
    assert not {row["position"] for row in blocked}.intersection(row["position"] for row in context["continuity"]["evidence"]), "SUPERSEDED_EVIDENCE"
    for channel in (context["continuity"]["evidence"], context["recent"], context.get("recalled", [])):
        encoded = json.dumps(channel, ensure_ascii=False)
        assert all(row[key] not in encoded for row in blocked for key in ("reply", "development") if row[key]), "STALE_ACCOUNT_CHANNEL"

def snapshot(folder):
    with database(folder) as db:
        return hashlib.sha256("\n".join(db.iterdump()).encode()).hexdigest()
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
            if role == "ARCHITECT":
                answer = dict(personRole='Смотритель мерной палаты', secondRole="", thirdRole="",
                              place="Дом ремесленных мер", person="Смотритель", need="Сверить приборы",
                              opening="На столах разложены мерки разных мастерских.", central="Сравнить гири",
                              side="Обсудить устройство свистка", secondPerson="", secondNeed="",
                              thirdPerson="", thirdNeed="", pastWitness="OPENING", pastHours="12",
                              pastAccount="Смотритель открыл ставни перед рассветом.")
            elif role == "ACTIVITY":
                assert context["current"] == self.server.words, "ACTIVITY_WORDS"
                answer = dict(kind="NONE", reply="")
            elif role == "ACCOUNT_REVIEW":
                if "source" in schema["schema"]["properties"]:
                    assert getattr(self.server, "witness_inquiry", False) and self.server.words == self.server.private_words, "UNEXPECTED_WITNESS_SOURCE"
                    answer = witness_source(context, schema, self.server.words)
                else:
                    answer = self.account_scope(context, schema) if "scopeOnly" in context else self.account_review(context, schema)
            else:
                assert role == "GM" and context["current"]["words"] == self.server.words, "UNEXPECTED_GM"
                assert not context.get("worldResponseOnly"), "UNEXPECTED_REPAIR"
                if getattr(self.server, "witness_inquiry", False):
                    assert "newsTopics" not in context, "NEWS_TOPICS_AFTER_OTHER"
                if self.server.words != self.server.private_words:
                    assert all(text not in json.dumps(context, ensure_ascii=False) for text in PRIVATE), "PRIVATE_CONTEXT_LEAK"
                answer = self.server.answer
                if self.server.lookup:
                    answer = self.recalled(context)
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"]), "SCHEMA_FIELDS"
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items()), "SCHEMA_ENUM"
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(str(error))
            self.send_response(500)
            body = b"SCRIPTED provider refused missing or invalid evidence"
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def account_scope(self, context, schema):
        assert_account_scope(context, schema, self.server.words)
        assert self.server.calls[-3:] == ["ACTIVITY", "ACCOUNT_REVIEW", "ACCOUNT_REVIEW"], "ACCOUNT_SCOPE_CALL_SEQUENCE"
        self.server.scope_checks += 1
        return dict(scope="PLAY")

    def account_review(self, context, schema):
        assert self.server.lookup, "UNEXPECTED_ACCOUNT_REVIEW"
        accounts = [account_clip(row["position"], row["outcome"]) for row in self.server.expected]
        assert_account_review(context, schema, self.server.words, accounts)
        self.server.reviews.append(dict(positions=[row["position"] for row in accounts], statuses=["SET"] * len(accounts)))
        return dict({str(row["position"]): "SET" for row in accounts}, purpose="NEW")

    def recalled(self, context):
        evidence = context["continuity"]["evidence"]
        expected = self.server.expected
        if context["current"]["kind"] == "FREE":
            accounts = [account_clip(row["position"], row["outcome"]) for row in expected]
            assert_account_focus(context, accounts, accounts[-1])
            expected = expected[-1:]
        else:
            assert "accountFocus" not in context, "QUESTION_WAS_GROUNDED"
            assert context["continuity"]["relatedOutcomes"] == self.server.question_accounts, "QUESTION_ACCOUNTS_CHANGED"
        positions = [row["position"] for row in evidence]
        found = [row for row in evidence if row["position"] in {e["position"] for e in expected}]
        observation = dict(kind=context["current"]["kind"], seat=context["current"]["seat"],
                           evidence=evidence, expected=expected, recentSize=len(context["recent"]), complete=found == expected or context["current"]["kind"] == "FREE")
        self.server.observations.append(observation)
        assert positions == sorted(set(positions)) and len(evidence) <= 16, "EVIDENCE_ORDER_OR_CAPACITY"
        assert all(e["intention"] not in [r["hero"] for r in context["recent"]] for e in expected), "TARGET_IN_RECENT"
        if context["current"]["kind"] == "QUESTION":
            assert found == expected, "MISSING_DIALOGUE_EVIDENCE"
        else:
            assert not found, "DUPLICATE_SELECTED_EVIDENCE"
        latest = expected[-1]["outcome"]["development"]
        if context["current"]["kind"] == "QUESTION":
            return dict(kind="ANSWER", reply=latest, development="")
        return scene(latest, "Смотритель оставляет сообщение на виду и ждёт следующей реплики.")

def speak(p, words, answer, kind="FREE", thread=None, lookup=False, review=None, witness=False):
    p.model.words, p.model.answer, p.model.lookup = words, answer, lookup
    p.model.witness_inquiry = witness
    assert not witness or kind == "QUESTION" and not lookup, "WITNESS_SOURCE_WITH_RELATED_OUTCOMES"
    calls = len(p.model.calls)
    command = p.say(words, kind, thread)
    roles = ["ACTIVITY"] if kind == "FREE" else []
    needs_review = lookup and kind == "FREE" if review is None else review
    if needs_review:
        roles.extend(["ACCOUNT_REVIEW", "ACCOUNT_REVIEW"])
    if witness:
        roles.append("ACCOUNT_REVIEW")
    roles.append("GM")
    assert p.model.calls[calls:] == roles, "MODEL_CALL_SEQUENCE"
    accepted = snapshot(p.folder)
    p.resume(command)
    assert snapshot(p.folder) == accepted, "REPLAY_CHANGED_SQLITE"
    assert p.model.calls[calls:] == roles, "REPLAY_REPEATED_MODEL_CALLS"
    return command

def handoff(p, seat):
    p.seat(seat)
    assert all(text not in json.dumps(p.view, ensure_ascii=False) for text in PRIVATE), "PRIVATE_PHONE_LEAK"

def campaign(home, folder, env, model, count):
    folder.mkdir(mode=0o700)
    p = model.active = bots["Table"](home, folder, env, model)
    p.handoffs, model.calls, model.failures, model.observations, model.reviews, model.scope_checks = 0, [], [], [], [], 0
    seats = [f"p{i + 1}" for i in range(count)]
    starter = seats[-1]
    heroes = [dict(seat=s, character=("Лира", "Тален", "Мирен", "Ольса")[i], basis="FIGHTER", skin=None) for i, s in enumerate(seats)]
    p.step("CREATE", seat=starter, starter=starter, heroes=heroes, premise="Город мастерских изучает старые способы измерения. Мы хотим разговаривать с жителями без обязательного задания.")
    assert p.view["seat"] == starter
    p.step("ACCEPT")
    assert p.view["seat"] == starter
    for seat in seats:
        handoff(p, seat)
        p.step("SHEET", **bots["SHEET"])
    handoff(p, starter)
    actors = copy.deepcopy(stored(folder)[1]["actors"])
    model.private_words = f"Что скрывает {KEY}? {PRIVATE[0]}."
    expected = []
    for index, (words, reply, development) in enumerate(SCENES):
        if index in (6, 14):
            answer = (scene(f"Смотритель предлагает условный знак «{KEY}» для встречи.", "Встреча назначена у печной галереи.") if index == 6 else
                      scene("Смотритель сообщает, что галерея закрыта на просушку.", f"{KEY}: встреча перенесена к лодочной пристани; прежнее место отменено."))
            marker = speak(p, "Обсуждаю место следующей беседы." if index == 6 else "Уточняю, сохранились ли условия встречи.", answer)
            history = stored(folder)[1]["base"]["story"]["history"]
            expected.append(dict(position=len(history), intention=history[-1]["hero"], outcome=answer))
            p.resume(marker)
        last = speak(p, words, scene(reply, development))
        if index == 9:
            p.restart()
            p.resume(last)
            continued = p.step("CONTINUE")
            p.resume(continued)
    for i, seat in enumerate(seats):
        handoff(p, seat)
        speak(p, "Выбираю предложенное сравнение гирь." if i % 2 else "Отказываюсь от сравнения гирь, оставляя выбор остальным.",
              scene("Смотритель признаёт самостоятельный выбор.", "Приглашение остальных остаётся открытым."), "FOLLOW" if i % 2 else "DECLINE", "CENTRAL")
    handoff(p, starter)
    before = stored(folder)[1]["base"]["story"]["history"]
    speak(p, model.private_words, dict(kind="ANSWER", reply=PRIVATE[1], development=""), "QUESTION")
    assert stored(folder)[1]["base"]["story"]["history"] == before, "QUESTION_ADDED_PUBLIC_HISTORY"
    last = speak(p, "Возвращаюсь к обсуждению открытых ставней.", scene("Смотритель указывает на закреплённую створку.", "Окно остаётся открытым для света."))
    target = seats[0]
    if target != starter:
        last = p.step("PASS", next=target)
        p.handoffs += 1
        assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat=target)
    p.restart()
    p.resume(last)
    p.reveal()
    continued = p.step("CONTINUE")
    p.resume(continued)
    model.expected = expected
    history = stored(folder)[1]["base"]["story"]["history"]
    own = [i + 1 for i, row in enumerate(history) if row["hero"]["seat"] == starter]
    assert all(e["position"] not in (own[0], own[-1]) and e["position"] <= len(history) - 6 for e in expected)
    with database(folder) as source, sqlite3.connect(folder / "before-action.sqlite") as backup:
        source.backup(backup)
    write(folder / "before-action.json", dict(cue=CUE, seat=target, expected=expected, revision=p.view["revision"], response=p.response))
    before, command = snapshot(folder), p.command("SPEAK", line=dict(seat=target, kind="FREE", thread=None, words=CUE), confirmed=True)
    try:
        last = speak(p, CUE, None, lookup=True)
        free = "PASS"
    except AssertionError as error:
        assert "MISSING_DIALOGUE_EVIDENCE" in model.failures and error.args[0][2] == dict(status=503, view=None), error
        assert snapshot(folder) == before, "FAILED_FREE_MUTATED_SQLITE"
        p.call(command, 503)
        assert snapshot(folder) == before, "FAILED_FREE_RETRY_MUTATED_SQLITE"
        free = "FAIL"
        p.resume()
    public = copy.deepcopy(stored(folder)[1]["base"]["story"]["history"])
    model.question_accounts = [account_clip(row["position"], row["outcome"]) for row in expected]
    if free == "PASS":
        model.question_accounts = (model.question_accounts + [account_clip(len(public), public[-1]["gm"])])[-3:]
    last = speak(p, f"Где теперь встреча со знаком «{KEY}»?", None, "QUESTION", lookup=True)
    assert stored(folder)[1]["base"]["story"]["history"] == public, "QUESTION_CHANGED_HISTORY"
    final_snapshot = snapshot(folder)
    p.restart()
    p.resume(last)
    assert snapshot(folder) == final_snapshot, "RESTART_REPLAY_CHANGED_SQLITE"
    rows, final = stored(folder)
    assert [row[2:6] for row in rows] == p.events and len({r[1] for r in rows}) == 3, "EVENT_OR_SESSION_LEDGER"
    assert final["actors"] == actors and len(final["base"]["receipts"]) == len(rows), "RESOURCES_OR_RECEIPTS_CHANGED"
    decisions = {(r["hero"]["seat"], r["hero"]["kind"]) for r in final["base"]["story"]["history"] if r["hero"]["thread"] == "CENTRAL"}
    assert decisions == {(s, "FOLLOW" if i % 2 else "DECLINE") for i, s in enumerate(seats)}, "OTHER_PLAYER_CHOICES_LOST"
    p.restart()
    result = dict(status=free, seats=count, starter=starter, callbackSeat=target, evenings=3, streamProcesses=p.process_count,
                  processRestarts=p.process_count - 1, handoffs=p.handoffs, fillerEpisodes=len(SCENES) + 1,
                  callback=CUE, expected=expected, observations=model.observations, providerFailures=model.failures, accountReviews=model.reviews, accountScopeChecks=model.scope_checks,
                  revisions=len(rows), freeAtomicOnMissingContext=True if free == "FAIL" else None, acceptedReceiptsReplayed=True,
                  opaqueHandoffAcrossRestart=count > 1, questionSeparate=True, recallDisabled=True)
    write(folder / "proof.json", result)
    write(folder / "views.json", p.views)
    return result

def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + "Assertions must be enabled.")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED", tables=[], distribution=str(home), scriptSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  limitation="Packaged JVM stream and SQLite only; no live AI, browser, physical phone or human acceptance",
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-campaign-dialogue", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            for count in (1, 2, 3, 4):
                report["tables"].append(campaign(home, root / f"seats-{count}", env, model, count))
                write(root / "proof.json", report)
            report["status"] = "PASS" if all(t["status"] == "PASS" for t in report["tables"]) else "FAIL"
        except Exception:
            report["status"] = "FAIL"
            (root / "failure.txt").write_text(traceback.format_exc())
            raise
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(dict(status=report["status"], tables=[{k: t[k] for k in ("seats", "status", "streamProcesses", "processRestarts")} for t in report["tables"]])))
    if report["status"] != "PASS":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
