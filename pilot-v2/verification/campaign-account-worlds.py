#!/usr/bin/env python3
"""SCRIPTED: python3 -B campaign-account-worlds.py DIST NEW_OUTPUT.

A second world, 1/4 seats, changed pledge, rumour and confirmed replacement;
solo cancellation without replacement. FREE classifies accounts, then checks
scopeOnly for SET before the GM. Scripted sign/reminder probes return PLAY.
Retains independent pre-FREE saves for later live comparison. No live AI,
browser, physical phone or human acceptance. All game writes use the server.
"""
import copy
import hashlib
import json
import os
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

b = runpy.run_path(str(Path(__file__).with_name("campaign-dialogue-branches.py")))
d = b["d"]
scene, write, stored = (d[k] for k in ("scene", "write", "stored"))
copy_database, clip = b["copy_database"], b["clip"]
KEY = "Лазурный штихель"
PRIVATE = ("Тайная охристая жилка", "Скрытая малиновая метка")
CUE = f"Возвращаюсь к Ивене: «{KEY.upper()}». Что мне теперь оставить в залог?"
QUESTION = f"Ивена, какой залог нужен за «{KEY}»?"
ACCOUNTS = (
    scene(f"Ивена: «{KEY}» выдаю под медную пряжку.",
          f"{KEY}: согласован залог — медная пряжка."),
    scene(f"Ивена: для «{KEY}» теперь нужен костяной гребень.",
          f"{KEY}: медная пряжка больше не подходит. Подтверждён залог — костяной гребень."),
    scene(f"Посетитель: будто за «{KEY}» просят жемчужную брошку.",
          f"{KEY}: это неподтверждённый слух посетителя. Ивена условий не меняла."),
    scene(f"Ивена: «{KEY}» теперь выдаю под шерстяной шарф.",
          f"{KEY}: костяной гребень больше не подходит. Подтверждён залог — шерстяной шарф."),
    scene(f"Ивена: выдачу «{KEY}» отменяю. Он нужен для моей работы.",
          f"{KEY}: выдача отменена без замены. Нового залога нет."),
)
ACCOUNT_KINDS = ("SET", "SET", "REPORT", "SET", "CANCEL")
# Each filler has its own two-word cue in both intention and response. None
# shares the tool cue; an unrelated recent conversation cannot answer it.
DETAILS = (
    ("Алый ирис", "раскрыл первый бутон"),
    ("Белый клевер", "растёт у ограды"),
    ("Синий люпин", "тянется к солнцу"),
    ("Розовый вереск", "пахнет после дождя"),
    ("Жёлтый нарцисс", "склонился над дорожкой"),
    ("Лиловый крокус", "появился раньше остальных"),
    ("Чёрный тюльпан", "отбросил длинную тень"),
    ("Серый шалфей", "сохнет на подносе"),
    ("Рыжий лишайник", "покрыл край камня"),
    ("Зелёный папоротник", "развернул новый лист"),
    ("Медовый донник", "привлёк первых пчёл"),
    ("Сизый можжевельник", "укрыл низкую стену"),
    ("Пурпурный георгин", "поднят на подпорке"),
    ("Бронзовый фенхель", "оставлен для семян"),
    ("Бордовый пион", "осыпал лепестки"),
    ("Кремовый дельфиниум", "достиг верхнего шнура"),
    ("Пёстрый барбарис", "укрепился на склоне"),
    ("Золотистый зверобой", "собран в сухой пучок"),
    ("Серебристый тимьян", "пускает новые побеги"),
    ("Лимонный базилик", "пересажен в широкий горшок"),
    ("Багряный амарант", "вырос выше изгороди"),
    ("Небесный василёк", "оставлен без подпорки"),
    ("Персиковый мак", "раскрыл мягкие лепестки"),
    ("Тёмный морозник", "сохранил прошлогодний лист"),
)


class GardenProvider(d["Provider"]):
    def recalled(self, context):
        model = self.server
        actual = context["continuity"].get("relatedOutcomes")
        current = context["current"]
        if current["kind"] == "QUESTION":
            assert actual == model.wanted, "MISSING_OR_MISATTRIBUTED_GARDEN_ACCOUNTS"
        else:
            assert "relatedOutcomes" not in context["continuity"], "RAW_ACCOUNTS_IN_FREE_GM"
            assert context.get("accountFocus") == model.focus, "WRONG_GARDEN_ACCOUNT_FOCUS"
            serialized = json.dumps(context, ensure_ascii=False)
            for row in model.all_accounts:
                if row["position"] != model.focus["position"]:
                    assert row["reply"] not in serialized and row["development"] not in serialized, "OLD_ACCOUNT_OR_RUMOUR_IN_GM"
            for row in model.all_expected:
                if row["position"] != model.focus["position"]:
                    assert row["intention"]["words"] not in serialized, "OLD_ACCOUNT_INTENTION_IN_GM"
        model.observations.append(dict(seat=context["current"]["seat"],
                                       kind=context["current"]["kind"],
                                       relatedOutcomes=actual, accountFocus=context.get("accountFocus"),
                                       expected=model.wanted))
        assert context["current"]["seat"] == model.target, "WRONG_CALLBACK_SEAT"
        assert context["current"]["kind"] == model.mode, "WRONG_CALLBACK_MODE"
        return model.response

    def review(self, context, schema):
        model = self.server
        assert set(context) == {"current", "accounts"}, "ACCOUNT_REVIEW_CONTEXT_FIELDS"
        assert context["current"] == model.words, "ACCOUNT_REVIEW_CURRENT_WORDS"
        history = stored(model.active.folder)[1]["base"]["story"]["history"]
        public = [clip(i + 1, row["gm"]) for i, row in enumerate(history) if row["gm"] in ACCOUNTS]
        assert context["accounts"] == public[-3:], "ACCOUNT_REVIEW_MISSING_OR_WRONG_ACCOUNTS"
        d["assert_account_review"](context, schema, model.words, public[-3:])
        result = {}
        for row in context["accounts"]:
            answer = scene(row["reply"], row["development"])
            result[str(row["position"])] = ACCOUNT_KINDS[ACCOUNTS.index(answer)]
        model.reviews.append(dict(current=context["current"], accounts=context["accounts"], classification=result))
        model.review_seen = True
        model.review_status = next((status for status in reversed(list(result.values())) if status in ("SET", "CANCEL")), None)
        return dict(result, purpose="NEW")

    def account_scope(self, context, schema):
        assert self.server.review_status == "SET", "SCOPE_WITHOUT_SET"
        return super().account_scope(context, schema)

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            schema = request["response_format"]["json_schema"]
            role = schema["name"]
            context = json.loads(request["messages"][1]["content"])
            self.server.calls.append(role)
            if role == "ARCHITECT":
                answer = dict(personRole='Садовница', secondRole="", thirdRole="",
                              place="Питомник сухого плато", person="Ивена", need="Вырастить редкие саженцы",
                              opening="Между грядками разложены садовые инструменты.", central="Осмотреть рассаду",
                              side="Поговорить о прививках", secondPerson="", secondNeed="", thirdPerson="", thirdNeed="",
                              pastWitness="OPENING", pastHours="12", pastAccount="Ивена укрыла молодые побеги от ветра.")
            elif role == "ACTIVITY":
                assert context["current"] == self.server.words, "ACTIVITY_WORDS"
                assert all(text not in json.dumps(context, ensure_ascii=False) for text in PRIVATE), "PRIVATE_ACTIVITY_LEAK"
                answer = dict(kind="NONE", reply="")
            elif role == "ACCOUNT_REVIEW":
                if "source" in schema["schema"]["properties"]:
                    assert self.server.witness_inquiry and self.server.words == self.server.private_words, "UNEXPECTED_WITNESS_SOURCE"
                    answer = d["witness_source"](context, schema, self.server.words)
                else:
                    assert all(text not in json.dumps(context, ensure_ascii=False) for text in PRIVATE), "PRIVATE_REVIEW_LEAK"
                    answer = self.account_scope(context, schema) if "scopeOnly" in context else self.review(context, schema)
            else:
                assert role == "GM" and context["current"]["words"] == self.server.words, "UNEXPECTED_GM"
                assert not context.get("worldResponseOnly"), "UNEXPECTED_REPAIR"
                if self.server.witness_inquiry:
                    assert "newsTopics" not in context, "NEWS_TOPICS_AFTER_OTHER"
                if self.server.words != self.server.private_words:
                    assert all(text not in json.dumps(context, ensure_ascii=False) for text in PRIVATE), "PRIVATE_CONTEXT_LEAK"
                answer = self.recalled(context) if self.server.lookup else self.server.answer
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"]), "SCHEMA_FIELDS"
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items()), "SCHEMA_ENUM"
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(str(error))
            self.send_response(500)
            body = b"SCRIPTED garden provider refused invalid evidence"
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def say(p, words, answer, kind="FREE", thread=None, lookup=False):
    p.model.words, p.model.answer, p.model.lookup = words, answer, lookup
    p.model.witness_inquiry = kind == "QUESTION" and not lookup
    assert not p.model.witness_inquiry or words == p.model.private_words, "UNEXPECTED_ORDINARY_QUESTION"
    start = len(p.model.calls)
    p.model.review_status, p.model.review_seen = None, False
    command = p.say(words, kind, thread)
    calls = p.model.calls[start:]
    roles = ["ACTIVITY"] if kind == "FREE" else []
    if p.model.review_seen:
        roles.append("ACCOUNT_REVIEW")
        if p.model.review_status == "SET":
            roles.append("ACCOUNT_REVIEW")
    if p.model.witness_inquiry:
        roles.append("ACCOUNT_REVIEW")
    roles.append("GM")
    assert calls == roles, ("MODEL_CALL_SEQUENCE", calls, roles)
    if kind == "FREE" and lookup:
        expected = ["ACTIVITY", "ACCOUNT_REVIEW"]
        if p.model.focus["status"] == "SET":
            expected.append("ACCOUNT_REVIEW")
        assert calls == expected + ["GM"], "MISSING_OR_UNEXPECTED_ACCOUNT_SCOPE"
    accepted = d["snapshot"](p.folder)
    p.resume(command)
    assert d["snapshot"](p.folder) == accepted, "REPLAY_CHANGED_SQLITE"
    assert p.model.calls[start:] == calls, "REPLAY_REPEATED_MODEL_CALLS"
    return command


def deliver(p, model, words, kind, answer):
    model.response = answer
    command = say(p, words, None, kind, lookup=True)
    assert p.view["answer"] == answer, "WRONG_RENDERED_ACCOUNT"
    accepted = d["snapshot"](p.folder)
    p.restart()
    p.resume(command)
    assert p.view["answer"] == answer and d["snapshot"](p.folder) == accepted, "REPLAY_CHANGED_ACCOUNT"
    assert not model.failures


def filler(p, index):
    key, fact = DETAILS[index % len(DETAILS)]
    return say(p, f"Рассматриваю растение «{key}». Что с ним?",
               scene(f"Ивена: «{key}» {fact}.", f"{key} остаётся на своей грядке."))


def remember(p, index, expected):
    words = (
        f"Ивена, на каких условиях вы дадите «{KEY}»?",
        f"Ивена, прежний залог за «{KEY}» ещё подходит?",
        f"Спрашиваю посетителя, что он слышал про «{KEY}».",
        f"Прошу Ивену подтвердить новые условия: «{KEY}».",
        f"Уточняю у Ивены, отменяет ли она выдачу: «{KEY}».",
    )[index]
    say(p, words, ACCOUNTS[index])
    history = stored(p.folder)[1]["base"]["story"]["history"]
    expected.append(dict(position=len(history), intention=history[-1]["hero"], outcome=ACCOUNTS[index]))


def seed(home, folder, env, model, count):
    folder.mkdir(mode=0o700)
    p = model.active = d["bots"]["Table"](home, folder, env, model)
    p.handoffs = 0
    model.calls, model.failures, model.observations, model.reviews, model.scope_checks = [], [], [], [], 0
    model.private_words, model.lookup = None, False
    seats = [f"p{i + 1}" for i in range(count)]
    starter = seats[-1]
    heroes = [dict(seat=s, character=("Дея", "Рувен", "Сайла", "Норик")[i], basis="FIGHTER", skin=None)
              for i, s in enumerate(seats)]
    p.step("CREATE", seat=starter, starter=starter, heroes=heroes,
           premise="Питомник редких растений на сухом плато. Мы беседуем с садовниками и сами выбираем занятия без обязательного задания.")
    assert p.view["seat"] == starter
    p.step("ACCEPT")
    assert p.view["seat"] == starter
    for seat in seats:
        p.seat(seat)
        p.step("SHEET", **d["bots"]["SHEET"])
    p.seat(starter)
    expected = []
    for index in range(24):
        if index in (6, 14):
            remember(p, 0 if index == 6 else 1, expected)
        last = filler(p, index)
        if index == 10:
            p.restart()
            p.resume(last)
            p.resume(p.step("CONTINUE"))
    p.seat(seats[0])
    model.private_words = f"Что скрывает Ивена? {PRIVATE[0]}."
    before = copy.deepcopy(stored(folder)[1]["base"]["story"]["history"])
    say(p, model.private_words, dict(kind="ANSWER", reply=PRIVATE[1], development=""), "QUESTION")
    assert stored(folder)[1]["base"]["story"]["history"] == before, "PRIVATE_ADDED_HISTORY"
    # Clear the private phone answer before another seat sees the screen.
    filler(p, 0)
    p.seat(starter)
    p.restart()
    p.resume()
    p.resume(p.step("CONTINUE"))
    p.restart()
    return dict(response=p.response, expected=expected, starter=starter, seats=count)


def branch(home, folder, source, info, env, model, variant):
    folder.mkdir(mode=0o700)
    copy_database(source / "campaign.sqlite", folder / "campaign.sqlite")
    p = model.active = d["bots"]["Table"](home, folder, env, model)
    p.handoffs, p.response = 0, info["response"]
    model.calls, model.failures, model.observations, model.reviews, model.scope_checks = [], [], [], [], 0
    model.lookup, model.private_words = False, None
    p.resume()
    expected = copy.deepcopy(info["expected"])
    if variant in ("rumour", "confirmed"):
        remember(p, 2, expected)
    if variant == "confirmed":
        filler(p, 2)
        remember(p, 3, expected)
    if variant == "cancelled":
        remember(p, 4, expected)
    for index in range(8, 16):
        filler(p, index)
    target = "p3" if info["seats"] == 4 else "p1"
    if target != p.view["seat"]:
        p.step("PASS", next=target)
        assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat=target)
    p.restart()
    p.resume()
    p.reveal()
    p.resume(p.step("CONTINUE"))
    assert p.view["seat"] == target
    assert all(text not in json.dumps(p.view, ensure_ascii=False) for text in PRIVATE)
    history = stored(folder)[1]["base"]["story"]["history"]
    own = [i + 1 for i, row in enumerate(history) if row["hero"]["seat"] == info["starter"]]
    assert all(e["position"] <= len(history) - 6 and e["position"] not in (own[0], own[-1]) for e in expected)
    model.wanted = [clip(e["position"], e["outcome"]) for e in expected][-3:]
    model.all_expected = expected
    model.all_accounts = [clip(e["position"], e["outcome"]) for e in expected]
    last_index = 4 if variant == "cancelled" else 3 if variant == "confirmed" else 1
    known = ACCOUNTS[last_index]["development"]
    focus = model.all_accounts[-1 if variant in ("confirmed", "cancelled") else 1]
    model.focus = dict(status=ACCOUNT_KINDS[last_index], **focus)
    review = {str(row["position"]): ACCOUNT_KINDS[ACCOUNTS.index(scene(row["reply"], row["development"]))]
              for row in model.wanted}
    review["purpose"] = "NEW"
    # This immutable source is never used for the scripted final commands.
    copy_database(folder / "campaign.sqlite", folder / "before-action.sqlite")
    original = hashlib.sha256((folder / "before-action.sqlite").read_bytes()).hexdigest()
    manifest = dict(cue=CUE, question=QUESTION, seat=target, starter=info["starter"], seats=info["seats"],
                    variant=variant, revision=p.view["revision"], response=p.response,
                    expected=expected, relatedOutcomes=model.wanted, expectedStatement=known,
                    accountReview=review, accountScope=dict(scope="PLAY") if model.focus["status"] == "SET" else None,
                    accountFocus=model.focus,
                    sourceSha256=original, sourceFile="before-action.sqlite")
    write(folder / "before-action.json", manifest)
    write(folder / "LIVE-RU.json", dict(seat=target, kind="FREE", words=CUE, confirmed=True,
                                       expectedMeaning=known, accountReview=review,
                                       accountScope=manifest["accountScope"], accountFocus=model.focus,
                                       sourceSha256=original))
    # The replay check is scripted wire evidence, not model comprehension.
    before = stored(folder)[1]
    model.target, model.mode = target, "QUESTION"
    model.response = dict(kind="ANSWER", reply=known, development="")
    deliver(p, model, QUESTION, "QUESTION", model.response)
    assert stored(folder)[1]["base"]["story"]["history"] == before["base"]["story"]["history"]
    scope_before = model.scope_checks
    model.mode, model.response = "FREE", scene(known, "Ивена ждёт решения героя и не забирает его вещи.")
    deliver(p, model, CUE, "FREE", model.response)
    after = stored(folder)[1]
    assert after["actors"] == before["actors"] and after["minute"] == before["minute"]
    assert after["base"]["story"]["history"][:-1] == before["base"]["story"]["history"]
    assert len(model.observations) == 2 and not model.failures
    assert model.scope_checks - scope_before == (1 if model.focus["status"] == "SET" else 0), "ACCOUNT_SCOPE_COUNT"
    p.restart()
    assert hashlib.sha256((folder / "before-action.sqlite").read_bytes()).hexdigest() == original
    result = dict(status="PASS", seats=info["seats"], variant=variant, starter=info["starter"],
                  callbackSeat=target, source=str(folder / "before-action.sqlite"),
                  manifest=str(folder / "before-action.json"), expectedStatement=known,
                  observations=model.observations, accountReviews=model.reviews, accountScopeChecks=model.scope_checks, processCount=p.process_count,
                  preActionSourceUnchanged=True, privacy=True, replay=True)
    write(folder / "proof.json", result)
    write(folder / "views.json", p.views)
    print(json.dumps({k: result[k] for k in ("status", "seats", "variant", "source")}), flush=True)
    return result


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + "Assertions must be enabled.")
    home, root = [Path(arg).resolve() for arg in sys.argv[1:]]
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="RUNNING", provider="SCRIPTED", playerController="SCRIPTED", distribution=str(home),
                  scriptSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(), results=[],
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))},
                  limitation="Scripted packaged JVM and SQLite proof only; live AI and human acceptance unexecuted")
    with HTTPServer(("127.0.0.1", 0), GardenProvider) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_RECALL="0",
                   AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-garden-accounts")
        try:
            for count in (1, 4):
                source = root / f"seed-{count}"
                info = seed(home, source, env, model, count)
                write(source / "seed.json", info)
                variants = ("changed", "rumour", "confirmed", "cancelled") if count == 1 else ("changed", "rumour", "confirmed")
                for variant in variants:
                    report["results"].append(branch(home, root / f"seats-{count}-{variant}", source, info, env, model, variant))
                    write(root / "proof.json", report)
            report["status"] = "PASS"
        except Exception:
            report["status"] = "FAIL"
            (root / "failure.txt").write_text(traceback.format_exc())
            raise
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(dict(status=report["status"], cases=len(report["results"]))))


if __name__ == "__main__":
    main()
