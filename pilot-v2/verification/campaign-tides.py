"""Two-evening, 25-step capability probe. Scripted provider, real CLI, no player data.
Run from verification against an unpacked distribution and a fresh evidence directory.
The report distinguishes server mechanics, narrative-only input and unsupported steps.
"""
from contextlib import closing
import json
import os
import runpy
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).with_name("campaign-spells.py")))
Probe, stored, SHEET, WORD, BOLT = (shared[k] for k in ("Probe", "stored", "SHEET", "WORD", "BOLT"))
witness_source = shared["shared"]["witness_source"]
PREMISE = ("На базальтовой гряде стоит город Три Прилива. Три прачечных двора делят дождевую воду, "
           "а старый паромщик вернулся без парома и утверждает, что река вчера текла вспять. "
           "По ночам в заброшенной водяной мельнице слышен второй механизм, хотя колёса сняты.")
INFLUENCE_WORDS = "Предлагаю прекратить плату и сначала выяснить, кому принадлежит сбор."
INFLUENCE_REPLY = dict(reception="HESITANT", attitude="HOSTILE", skill="PERSUASION", repeat="NEW",
                       onAgreement="Ладно, сначала выясним, кому принадлежит сбор.",
                       onRefusal="Нет, я не стану обсуждать право на сбор.")
OPENING_ACCOUNT = "Ночью я видел, как речная вода поднялась до третьей зарубки на столбе."
MARKET_ACCOUNT = "Вчера я заметила свежую трещину на камне под рыночными перилами."
RETURN_CHANGE = "Эрн вывесил сверенный список лодок рядом с городской доской."
RETURN_OPPORTUNITY = "Можно спросить Эрна о лодках из нового списка."
NEWS_QUESTION = "Что изменилось в городе за последние три дня?"
HIRE_WORDS = "Хочу узнать у свидетеля, кто владеет складской лодкой, и обсудить условия."
HIRE_QUESTION = "Какие у меня действующие договоры найма?"
HIRE_PERSON, HIRE_WORK, HIRE_ASSET = "Мира", "Перевозить пассажиров на своей лодке", "Складская лодка"
ORDINARY_WITNESS_QUESTIONS = (HIRE_QUESTION, "Ян, что ты знаешь о помощи у двора?", "Эрн, что ты знаешь о помощи у двора?")


RETURN_RESIDENTS = {"OPENING": dict(person="Эрн", need="Сверить список лодок", id="resident:opening",
                                    role="Городской учётчик лодок")}


def respond(role, context, schema=None):
    encoded = json.dumps(context, ensure_ascii=False)
    assert all(account not in encoded for account in (OPENING_ACCOUNT, MARKET_ACCOUNT)), "Private witness account leaked to model"
    if role == "ACCOUNT_REVIEW":
        if context.get("current") == NEWS_QUESTION:
            choices = schema["schema"]["properties"]["source"]["enum"]
            stage = "SOURCE" if choices == ["PAST", "PRESENT", "OTHER"] else "CONFIRM"
            return witness_source(context, schema, NEWS_QUESTION, stage=stage, source="PAST")
        assert context.get("current") in ORDINARY_WITNESS_QUESTIONS, "UNEXPECTED_WITNESS_QUESTION"
        return witness_source(context, schema, context["current"])
    if role == "ARCHITECT":
        if context.get("serviceInquiry"):
            assert set(context) == {"serviceInquiry", "witness", "need", "place", "opening", "current", "contacts",
                                    "premise", "localChange"}
            assert context["premise"] == PREMISE and context["localChange"]["person"] == "Эрн"
            assert context["witness"] == "Эрн" and context["need"] == "Сверить список лодок"
            assert context["place"] == "Площадь" and context["opening"] == "У городской доски стоит Эрн."
            assert context["current"] == HIRE_WORDS
            contacts = context["contacts"]
            assert isinstance(contacts, dict) and len(contacts) <= 1
            if contacts:
                key, offer = next(iter(contacts.items()))
                assert key.startswith("service:") and len(key) == 40
                assert offer == dict(person=HIRE_PERSON, work=HIRE_WORK, rate="SKILLED", asset=HIRE_ASSET)
                return dict(kind=key, person="", work="", asset="", reply="")
            return dict(kind="SKILLED", person=HIRE_PERSON, work=HIRE_WORK, asset=HIRE_ASSET, reply="")
        if context.get("placeReturn"):
            assert set(context) == {"placeReturn", "place", "opening", "elapsedMinutes", "returnResidents", "priorChange"}
            assert context["place"] == "Площадь" and context["opening"] == "У городской доски стоит Эрн."
            assert type(context["elapsedMinutes"]) is int and context["elapsedMinutes"] >= 66
            assert context["returnResidents"] == RETURN_RESIDENTS
            assert context["priorChange"] == ""
            return dict(witness="OPENING", change=RETURN_CHANGE, opportunity=RETURN_OPPORTUNITY)
        past = (dict(pastWitness="OPENING", pastHours="12", pastAccount=MARKET_ACCOUNT if context.get("localPassage") else OPENING_ACCOUNT)
                if context.get("placeMemory") is True else {})
        if context.get("localPassage"):
            assert context["from"] == "Площадь" and "набережную" in context["current"]
            return dict(personRole='Сборщица платы', secondRole='Грузчик', thirdRole='Торговка оружием',
                        place="Рыночная набережная", person="Рада", need="Собрать плату", feet="900",
                        opening="У проходного двора Ян рассыпал кладь. Рада и Лея стоят поодаль.",
                        secondPerson="Ян", secondNeed="Собрать кладь", thirdPerson="Лея", thirdNeed="Продать кинжал",
                        **past)
        return dict(personRole='Городской учётчик лодок', secondRole="", thirdRole="",
                    place="Площадь", person="Эрн", need="Сверить список лодок",
                    opening="У городской доски стоит Эрн.", central="Спросить о пароме", side="Послушать мельницу",
                    secondPerson="", secondNeed="", thirdPerson="", thirdNeed="",
                    **past)
    if role == "ACTIVITY":
        words = context["current"]
        if words == HIRE_WORDS:
            assert "HIRE_OPENING" in context["activities"], "Step 25 requires witness-addressed HIRE_OPENING"
            return dict(kind="HIRE_OPENING", reply="")
        if "набережную" in words:
            assert "WALK" in context["activities"]
            return dict(kind="WALK", reply="")
        if "на площадь" in words:
            assert context["paths"] == {"place:opening": "Площадь"}
            return dict(kind="RETURN", reply="place:opening")
        if "рассыпанную кладь" in words:
            assert context["beneficiaries"]["AID_SECOND"]["person"] == "Ян"
            return dict(kind="AID_SECOND", reply="")
        if "куплю" in words.lower():
            assert "BUY_THIRD" in context["activities"] and "weapon:dagger" in context["vendors"]["BUY_THIRD"]["items"]
            assert "purseCp" not in context
            return dict(kind="BUY_THIRD", reply="weapon:dagger")
        kind = "DUEL_OPENING" if "поединок" in words else "SHORT" if "отдых" in words else "NONE"
        return dict(kind=kind, reply="")
    if role == "CHECK":
        return dict(skill="PERCEPTION", ability="WIS", dc="13", onSuccess="Виден смоляной след.", onFailure="Верёвка мокрая.")
    if role == "TACTIC":
        if "influence" in context:
            request = context["influence"]
            assert set(request) == {"words", "person", "need", "place", "hero", "ceasefire", "previousFailures", "recent"}
            assert request["words"] == INFLUENCE_WORDS and request["person"] == "Рада"
            assert request["need"] == "Собрать плату" and request["place"] == "Рыночная набережная"
            assert request["hero"] == "Ари" and request["ceasefire"] is False
            assert request["previousFailures"] == [] and isinstance(request["recent"], list)
            return {k: INFLUENCE_REPLY[k] for k in ("reception", "attitude", "skill", "repeat")}
        if "parleyVoice" in context:
            assert context == {"parleyVoice": {"replyByResident": "Рада", "place": "Рыночная набережная",
                                              "quoteFromHero": {"author": "Ари", "words": INFLUENCE_WORDS},
                                              "ceasefire": False, "approach": "PERSUASION"}}
            return {k: INFLUENCE_REPLY[k] for k in ("onAgreement", "onRefusal")}
        battle = context["battle"]
        if (context.get("current") or {}).get("words") == INFLUENCE_WORDS:
            assert battle["next"] == "p1" and not battle["reaction"] and battle["canAct"]
            assert "PARLEY:resident:opening" in context.get("influenceTargets", {}), "Step 13 requires named influenceTargets"
            target = context["influenceTargets"]["PARLEY:resident:opening"]
            assert target == {"person": "Рада", "need": "Собрать плату"}
            return dict(order="PARLEY:resident:opening")
        legal = battle["legal"]
        if battle["next"] != "npc":
            return dict(order="UNKNOWN")
        if battle["reaction"]:
            return dict(order="ACCEPT")
        if battle["round"] >= 4 and "TRUCE" in legal:
            return dict(order="TRUCE")
        return dict(order="STRIKE:p2" if "STRIKE:p2" in legal else "END_TURN")
    assert role == "GM"
    line = context["current"]
    if line["kind"] == "QUESTION" and line["words"] in ORDINARY_WITNESS_QUESTIONS:
        assert "newsTopics" not in context, "NEWS_TOPICS_AFTER_OTHER"
    if line["kind"] == "QUESTION" and line["words"] == HIRE_QUESTION:
        return dict(kind="MY_HIRES", reply="", development="")
    if line["kind"] == "QUESTION" and line["words"] == NEWS_QUESTION:
        raise AssertionError("Step 3 testimony must bypass ordinary GM")
    if line["kind"] == "FOLLOW" and line["thread"] == "CENTRAL":
        assert all(text in json.dumps(context["localChange"], ensure_ascii=False)
                   for text in (RETURN_CHANGE, RETURN_OPPORTUNITY)), "Return change absent from next GM context"
    if line["kind"] == "QUESTION" and ("купили" in line["words"] or "о помощи у двора" in line["words"]):
        key = "MY_AID_AND_PURCHASES" if "купили" in line["words"] else (
            "ASK_SECOND" if line["words"].startswith("Ян") else "ASK_OPENING")
        assert key in context["memoryTopics"] and "рассыпанную кладь" not in json.dumps(context, ensure_ascii=False)
        return dict(kind=key, reply="", development="")
    if line["kind"] == "QUESTION" and "кинжал" in line["words"]:
        reference = ("RECEIPT" if "купил" in line["words"] else "PRICE") + ":weapon:dagger"
        assert context["marketTopics"][reference] == "Кинжал" and "purseCp" not in context
        return dict(kind=reference, reply="300 золотых", development="")
    if line["kind"] == "QUESTION":
        return dict(kind="ANSWER", reply="Что именно вас интересует?", development="")
    if "узлом" in line["words"]:
        return dict(kind="RULE", reply="Что различимо на верёвке?", development="")
    return dict(kind="SCENE", reply="У воды слышен плеск.", development="Прохожие останавливаются у перил.")


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = body["response_format"]["json_schema"]
        role = schema["name"]
        self.server.calls.append(role)
        context = json.loads(body["messages"][1]["content"])
        if role == "ARCHITECT" and not context.get("placeReturn") and not context.get("serviceInquiry"):
            self.server.place_memory.append(context.get("placeMemory") is True)
        if role == "ACCOUNT_REVIEW":
            choices = schema["schema"]["properties"]["source"]["enum"]
            if choices == ["PAST", "OTHER"]:
                assert self.server.witness_reviews[-1:] == [dict(stage="SOURCE", context=dict(current=NEWS_QUESTION))], "STEP_3_CONFIRM_ORDER"
            stage = "SOURCE" if choices == ["PAST", "PRESENT", "OTHER"] else "CONFIRM"
            self.server.witness_reviews.append(dict(stage=stage, context=context))
        answer = respond(role, context, schema)
        props = schema["schema"]["properties"]
        answer = {k: answer[k] for k in props}
        assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items())
        data = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class Tides(Probe):
    def call(self, payload, expected=200):
        result = subprocess.run([self.home / "bin/server-app", "--campaign", "data/catalog-v2.sqlite", self.folder],
                                cwd=self.home, env=self.env, input=json.dumps(payload).encode(), capture_output=True,
                                check=True, timeout=60)
        data = json.loads(result.stdout)
        assert data["status"] == expected, (payload.get("verb"), data["status"], self.response["view"].get("revision"))
        self.metrics.extend(line for line in result.stderr.decode().splitlines() if line.startswith("STORY_METRICS "))
        return data

    def lost_response(self, verb, **inputs):
        cmd = self.command(verb, **inputs)
        committed = self.call(cmd)
        # Discard the command reply as a client would after a connection loss.
        before, calls = stored(self.folder), list(self.model.calls)
        self.response = self.call({})
        assert self.response == committed and self.view["revision"] == cmd["expected"] + 1
        assert stored(self.folder) == before and self.model.calls == calls
        self.views.append(dict(verb=verb, input=inputs, response=self.response))
        self.events.append((self.view["revision"], cmd["operation"], cmd["seat"], verb))
        self.resume(cmd)
        return cmd

    def uncover(self, seat=None):
        if self.view["phase"] == "HANDOFF":
            assert set(self.view) == {"phase", "seat", "revision"}
            self.step("REVEAL")
        if seat and self.view["seat"] != seat:
            self.step("PASS", next=seat)
            self.uncover()
        if seat:
            assert self.view["seat"] == seat

    def say(self, words, kind="FREE", thread=None):
        line = dict(seat=self.view["seat"], kind=kind, thread=thread, words=words)
        return self.step("SPEAK", line=line, confirmed=kind != "QUESTION")

    def mark(self, step, status, result):
        trail, _ = stored(self.folder)
        game, session, revision, operation, seat, verb, minute = trail[-1]
        row = dict(step=step, status=status, result=result, game=game, session=session, revision=revision,
                   operation=operation, seat=seat, verb=verb, minute=minute, calls=len(self.model.calls))
        assert step not in self.report
        self.report[step] = row
        print(step, revision, status, result, flush=True)


def first(p):
    heroes = [dict(seat="p1", character="Ари", basis="BARD", skin=None),
              dict(seat="p2", character="Бран", basis="WIZARD", skin=None)]
    p.step("CREATE", starter="p1", heroes=heroes, premise=PREMISE)
    assert "firstVisitOpening" not in p.view
    p.opening = p.step("ACCEPT")
    assert "firstVisitOpening" not in p.view
    assert stored(p.folder)[1]["base"]["story"]["group"]["premise"] == PREMISE
    p.mark(1, "PASS", "World persisted from premise")
    for seat, spell, skills in [("p1", WORD, ["PERCEPTION", "PERSUASION", "INSIGHT"]), ("p2", BOLT, ["ARCANA", "HISTORY"])]:
        p.uncover(seat)
        p.step("SHEET", **SHEET, classSkills=skills, spells=[spell], **({"preparedCureWounds": True} if seat == "p1" else {"backgroundGold": True}))
        assert p.view["selectedSpells"] == [spell]
    p.mark(2, "PASS", "Two server sheets, Bard and Wizard")
    p.uncover("p1")
    witness_news(p)
    for seat in ["p1", "p2"]:
        p.uncover(seat)
        for thread in ["CENTRAL", "SIDE"]:
            p.say("Мы не ищем паром и не идём к мельнице", "DECLINE", thread)
    lines = [x["hero"] for x in stored(p.folder)[1]["base"]["story"]["history"]]
    assert {(x["seat"], x["thread"]) for x in lines if x["kind"] == "DECLINE"} == {
        (s, k) for s in ("p1", "p2") for k in ("CENTRAL", "SIDE")}
    p.mark(4, "PASS", "Both players declined both threads separately")
    walk(p, "Идём на рыночную набережную, противоположную мельнице.", "Площадь", "Рыночная набережная")
    p.market = stored(p.folder)[1]["journey"]["current"]
    assert "Эрн" not in str(p.view["people"])
    with closing(shared["database"](p.folder)) as db:
        assert db.execute("SELECT from_key, to_key, feet FROM campaign_route_trail").fetchall() == [
            ("place:opening", p.market, 900)]
    p.mark(5, "PASS", "Both agreed separately, validated route 900 ft, three minutes once, different residents")
    cash = p.view["purseCp"]
    p.say("Помогаю прохожему собрать рассыпанную кладь, ничего не требуя.")
    assert p.view["activity"]["person"] == "Ян" and p.view["activity"]["kind"] == "AID"
    p.resume()
    p.aid = p.step("CONFIRM")
    p.resume(p.aid)
    assert p.view["purseCp"] == cash and not p.view["pack"]["items"]
    check_aid(p)
    p.mark(6, "PASS", "Confirmed help links Bran to Yan in the market, one record, no automatic reward")
    p.uncover("p1")
    p.say("Сравниваю следы верёвки на клади с узлом на перилах, не трогая вещи.")
    assert stored(p.folder)[1]["base"]["plan"]["dc"] == 13
    p.mark(7, "PASS", "Pending perception check")
    roll = p.step("ROLL")
    p.resume(roll)
    assert stored(p.folder)[1]["base"]["lastRoll"]
    p.mark(8, "PASS", "Roll confirmed and replayed once")
    p.uncover("p2")
    purchase(p)
    p.say("Вызываю на поединок Раду.")
    p.step("CONFIRM", speed=30, opponents=["resident:opening"])
    p.uncover()
    p.step("CONFIRM", join=True, speed=30)
    p.uncover()
    assert len(p.view["battle"]["members"]) == 3
    p.mark(12, "PASS", "Two heroes and one resident in initiative")


def walk(p, words, origin, target):
    assert p.view["seat"] == "p2"
    returning = target == "Площадь"
    architects = p.model.calls.count("ARCHITECT")
    old = p.view["minute"]
    p.say(words)
    road = p.view["activity"]
    assert (road["from"], road["to"], road["feet"], road["minutes"]) == (origin, target, 900, 3)
    assert p.view["world"]["place"] == origin
    assert p.model.calls.count("ARCHITECT") == architects + (0 if returning else 1)
    p.resume()
    p.resume(p.step("CONFIRM"))
    p.uncover("p1")
    assert p.view["pending"] is None and p.view["minute"] == old and p.view["activity"] == road
    assert p.model.calls.count("ARCHITECT") == architects + (0 if returning else 1)
    arrival = p.step("CONFIRM")
    assert p.model.calls.count("ARCHITECT") == architects + 1
    p.resume(arrival)
    if returning:
        p.returned = arrival
        development = stored(p.folder)[1]["base"]["story"]["history"][-1]["gm"]["development"]
        assert all(text in development for text in (RETURN_CHANGE, RETURN_OPPORTUNITY)), "Step 24 arrival must show change and opportunity"
    p.uncover("p2")
    assert p.view["world"]["place"] == target and p.view["minute"] == old + 3
    check_first_visit(p, returning)
    # Reopen in a fresh CLI process; resume also proves identical state, view and model-call count.
    p.resume()
    check_first_visit(p, returning)
    with closing(shared["database"](p.folder)) as db:
        rows = db.execute("SELECT object_key,place_key FROM campaign_hero_place_trail WHERE until_revision IS NULL "
                          "ORDER BY object_key").fetchall()
    here = stored(p.folder)[1]["journey"]["current"]
    assert rows == [("hero:p1", here), ("hero:p2", here)]


def check_first_visit(p, returning):
    assert p.view["seat"] == "p2"
    if not returning:
        assert "firstVisitOpening" not in p.view
        return
    opening = stored(p.folder)[1]["base"]["story"]["world"]["opening"]
    assert p.view["firstVisitOpening"] == opening
    assert p.view["world"]["opening"] == RETURN_CHANGE + " " + RETURN_OPPORTUNITY
    assert p.view["firstVisitOpening"] != p.view["world"]["opening"]


def place_reports(p):
    with closing(shared["database"](p.folder)) as db:
        return db.execute("SELECT object_key,witness_key,place_key,source,minute,account,opportunity "
                          "FROM campaign_place_report_trail ORDER BY revision").fetchall()


def witness_news(p):
    before, calls = stored(p.folder)[1], list(p.model.calls)
    assert all(text not in json.dumps(p.view["world"], ensure_ascii=False) for text in (OPENING_ACCOUNT, MARKET_ACCOUNT))
    question = p.say(NEWS_QUESTION, "QUESTION")
    assert p.model.calls == calls + ["ACCOUNT_REVIEW", "ACCOUNT_REVIEW"] and p.model.place_memory == [True], "Step 3 witness call sequence"
    assert p.model.witness_reviews == [dict(stage=stage, context=dict(current=NEWS_QUESTION)) for stage in ("SOURCE", "CONFIRM")], "Step 3 exact private-free wire"
    assert p.view["answer"] == dict(kind="ANSWER", reply=f"Эрн — «{OPENING_ACCOUNT}»", development=""), "Step 3 exact witness answer"
    assert MARKET_ACCOUNT not in p.view["answer"]["reply"]
    after = stored(p.folder)[1]
    for key in ("minute", "actors", "residents", "party", "journey"):
        assert after.get(key) == before.get(key), ("Step 3 spent state", key)
    assert after["base"]["story"] == before["base"]["story"], "A question must not create public fiction"
    report = "report:" + p.opening["operation"]
    assert place_reports(p) == [(report, "resident:opening", "place:opening", "BEFORE", -720, OPENING_ACCOUNT, "")]
    hearings = after["placeHistory"]["hearings"]
    assert len(hearings) == len(before["placeHistory"]["hearings"]) + 1
    assert hearings[-1] == dict(operation=question["operation"], revision=question["expected"] + 1,
                                witness="OPENING", place="place:opening", reports=[report])
    p.resume(question)
    p.mark(3, "PASS", "Ern recalls his persisted 12-hour witness report; exact observer/source audit, no public/model leak, no time/resources or replay calls")


def check_aid(p):
    with closing(shared["database"](p.folder)) as db:
        rows = db.execute("SELECT object_key, helper_key, recipient_key, place_key, revision, words FROM campaign_aid_trail").fetchall()
        assert len(rows) == 1 and "рассыпанную кладь" in rows[0][-1]
        assert rows[0][:-1] == ("aid:" + p.aid["operation"], "hero:p2", "resident:second:" + p.market.split(":")[1],
                                p.market, p.aid["expected"] + 1)


def check_title(p, owner):
    with closing(shared["database"](p.folder)) as db:
        rows = db.execute("SELECT object_key, seller_key, buyer_key, price_cp, revision "
                          "FROM campaign_purchase_trail").fetchall()
        assert rows == [(p.item, "resident:third:" + p.market.split(":")[1], "hero:p2", 200, p.purchase_revision)]
        history = db.execute("SELECT owner_key FROM campaign_weapon_ownership_trail "
                             "WHERE object_key=? ORDER BY revision", (p.item,)).fetchall()
        assert history == ([("hero:p2",)] if owner == "p2" else [("hero:p2",), ("hero:p1",)])
        assert db.execute("SELECT owner_key FROM campaign_weapon_ownership_trail "
                          "WHERE object_key=? AND until_revision IS NULL", (p.item,)).fetchall() == [("hero:" + owner,)]


def purchase(p):
    assert p.view["purseCp"] == 5000
    calls = len(p.model.calls)
    p.say("Сколько стоит кинжал?", "QUESTION")
    assert p.model.calls[calls:] == ["GM"], "Ambiguous news addressee must not trigger SOURCE"
    assert not p.view["activity"] and p.view["purseCp"] == 5000
    assert "200 медных" in p.view["answer"]["reply"] and "300" not in p.view["answer"]["reply"]
    p.say("Лея, куплю у тебя кинжал.")
    quote = dict(seller="resident:third", weapon="weapon:dagger", priceCp=200)
    assert p.view["activity"] == dict(kind="BUY", person="Лея", **quote)
    p.resume()
    p.reject("CONFIRM", **dict(quote, priceCp=1))
    cmd = p.step("CONFIRM", **quote)
    p.resume(cmd)
    p.item, p.purchase_revision = "item:" + cmd["operation"], p.view["revision"]
    assert p.view["purseCp"] == 4800
    assert [(x["instanceId"], x["id"]) for x in p.view["pack"]["items"]] == [(p.item, "weapon:dagger")]
    check_title(p, "p2")
    p.mark(9, "PASS", "Catalogue purchase, seller, one debit, one item and receipt after restart")
    p.step("GEAR", action="OFFER", instanceId=p.item, to="p1")
    p.uncover("p1")
    assert "purseCp" not in p.view and p.view["pack"]["offer"]["instanceId"] == p.item
    accept = p.step("GEAR", action="ACCEPT", instanceId=p.item)
    p.resume(accept)
    p.call(dict(accept, input=dict(accept["input"], action="DECLINE")), 409)
    p.uncover("p2")
    assert p.view["purseCp"] == 4800 and not p.view["pack"]["items"]
    p.uncover("p1")
    assert [x["instanceId"] for x in p.view["pack"]["items"]] == [p.item]
    check_title(p, "p1")
    p.mark(10, "PASS", "Accepted by Ari, same item and original buyer, conflicting repeat blocked")
    p.reject("GEAR", action="OFFER", instanceId="item:" + "e" * 32, to="p2")
    check_title(p, "p1")
    p.mark(11, "PASS", "Unknown second instance refused, no change in ownership or revision")



def influence(p):
    before = stored(p.folder)[1]
    battle = dict(p.view["battle"])
    assert battle["next"] == "p1" and battle["canAct"] and not battle["reaction"] and not battle["ended"]
    proposal = dict(kind="INFLUENCE", person="Рада", words=INFLUENCE_WORDS, ceasefire=False)
    attempts = (before.get("parleys") or {}).get("attempts", [])

    def unspent():
        current = stored(p.folder)[1]
        assert current["actors"] == before["actors"] and current["residents"] == before["residents"]
        assert current["party"] == before["party"], "Proposal must not spend an action or sample dice"
        assert current["parleys"]["attempts"] == attempts

    def proposed():
        assert p.view["parley"] == proposal and p.view["battle"] is None and p.view["pending"] is None
        unspent()

    calls = list(p.model.calls)
    speech = p.say(INFLUENCE_WORDS)
    assert p.model.calls == calls + ["TACTIC"]
    proposed()
    p.resume(speech)
    # Neither fresh commands nor a conflicting delivery may replace the saved recipient or result.
    for forged in (dict(person="Ян"), dict(recipient="resident:second"), dict(words="Отдайте монеты."),
                   dict(ceasefire=True), dict(outcome="AGREED"), dict(dice=[20]), dict(order="PEACE:resident:opening")):
        p.reject("CONFIRM", **forged)
        proposed()
    p.reject("CONFIRM", seat="p2")
    p.reject("BATTLE", order="END_TURN")
    changed_line = dict(speech["input"]["line"], words="Предлагаю немедленно прекратить бой.")
    p.call(dict(speech, input=dict(speech["input"], line=changed_line)), 409)
    p.resume()
    proposed()
    assert p.model.calls == calls + ["TACTIC"]
    cancelled = p.step("CANCEL")
    p.resume(cancelled)
    assert "parley" not in p.view and p.view["battle"] == battle
    unspent()
    speech = p.say(INFLUENCE_WORDS)
    p.resume(speech)
    proposed()
    assert p.model.calls == calls + ["TACTIC", "TACTIC"]

    confirmed = p.lost_response("CONFIRM")
    assert p.model.calls == calls + ["TACTIC", "TACTIC", "TACTIC", "TACTIC"]
    resolved = stored(p.folder)[1]
    result = p.view["battle"]
    assert "parley" not in p.view and p.view["pending"] is None
    assert result["next"] == "p1" and not result["reaction"] and not result["ended"] and not result["canAct"]
    assert result["round"] == battle["round"] and result["members"] == battle["members"] and result["legal"]
    dice = result["dice"]
    assert isinstance(dice, list) and len(dice) == 2, "Hostile Influence must show both disadvantage d20 faces"
    assert all(type(face) is int and 1 <= face <= 20 for face in dice)
    decision = resolved["party"]["decisions"][-1]
    assert decision["owner"] == "p1" and decision["key"] == "INFLUENCE"
    assert [face["result"] for face in decision["rolls"]] == dice
    assert [face["sides"] for face in decision["rolls"]] == [20, 20]
    # This fixture's first-level Bard has CHA 16 and trained Persuasion: +3 +2 versus commoner DC 15.
    selected = "onAgreement" if min(dice) + 5 >= 15 else "onRefusal"
    hidden = "onRefusal" if selected == "onAgreement" else "onAgreement"
    reply = p.view["answer"]["reply"]
    assert "Рада" in reply and INFLUENCE_REPLY[selected] in reply
    assert INFLUENCE_REPLY[hidden] not in json.dumps(p.view, ensure_ascii=False)
    assert shared["pool"](resolved["actors"]["p1"], "ACTION") == shared["pool"](before["actors"]["p1"], "ACTION") - 1
    assert resolved["actors"]["p2"] == before["actors"]["p2"] and resolved["residents"] == before["residents"]
    assert len(resolved["party"]["decisions"]) == len(before["party"]["decisions"]) + 1
    assert resolved["parleys"]["attempts"][:-1] == attempts
    assert len(resolved["parleys"]["attempts"]) == len(attempts) + 1 and resolved["parleys"]["pending"] is None
    for forged in (dict(person="Ян"), dict(outcome="AGREED"), dict(dice=[20])):
        p.call(dict(confirmed, input=forged), 409)
        p.resume(confirmed)
    p.reject("CONFIRM")
    assert stored(p.folder)[1] == resolved and p.model.calls == calls + ["TACTIC", "TACTIC", "TACTIC", "TACTIC"]
    p.mark(13, "PASS", "Addressed Influence, hostile disadvantage, one action; battle continues, cancel/restart/lost reply/replay safe, forged target/outcome blocked")

def conflict(p):
    for _ in range(52):
        p.uncover()
        b = p.view["battle"]
        if b["ended"]:
            break
        legal = b["legal"]
        if b["next"] == "npc":
            move = p.step("NPC_STEP")
            if b["reaction"] and 14 in p.report and 15 not in p.report:
                p.resume(move)
                p.mark(15, "PASS", "Reaction belongs to AI resident, no human handoff, receipt replayed")
        elif b["reaction"]:
            p.step("REACT", accept=False)
        elif b["next"] == "p1":
            if 13 not in p.report:
                influence(p)
            target = stored(p.folder)[1]["actors"]["p2"]
            if target["currentHp"] < target["maxHp"] and "HEALING_WORD:p2" in legal and 16 not in p.report:
                cmd = p.step("BATTLE", order="HEALING_WORD:p2")
                p.resume(cmd)
                assert p.view["battle"]["healed"] > 0
                p.mark(16, "PASS", "Ally actually healed with Healing Word")
            else:
                p.step("BATTLE", order="END_TURN")
        elif 13 in p.report and 14 not in p.report and "RETREAT:resident:opening" in legal:
            p.step("BATTLE", order="RETREAT:resident:opening")
            assert p.view["battle"]["reaction"]
            p.mark(14, "PASS", "Interrupted before leaving reach")
        else:
            p.step("BATTLE", order="END_TURN")
    assert p.view["battle"]["ended"]
    for step in (13, 14, 15, 16):
        if step not in p.report:
            p.mark(step, "BLOCKED", "Trigger absent in this run")
    p.mark(17, "PASS", "Encounter closed with " + p.view["battle"]["outcome"])
    old = stored(p.folder)[1]["minute"]
    p.say("Устраиваю короткий отдых.")
    p.step("CONFIRM")
    p.step("REST_FINISH")
    assert stored(p.folder)[1]["minute"] == old + 60
    p.mark(18, "PASS", "One hour rest without spending dice")
    p.resume()
    p.mark(19, "PASS", "Server closed, last saved revision readable")


def second(p):
    initial = stored(p.folder)[0]
    p.resume()
    p.uncover()
    cmd = p.step("CONTINUE")
    p.resume(cmd)
    rows = stored(p.folder)[0]
    assert rows[:-1] == initial and len({r[0] for r in rows}) == 1 and len({r[1] for r in rows}) == 2
    p.mark(20, "PASS", "New JVM, same game, second explicit session")
    p.uncover("p2")
    p.say("Что мы делали у проходного двора и что купили?", "QUESTION")
    reply = p.view["answer"]["reply"]
    assert all(part in reply for part in ["Ян", "рассыпанную кладь", "Лея", "Кинжал", "200 медных"])
    check_aid(p)
    check_title(p, "p1")
    p.mark(21, "PASS", "Bran recalled assistance and sale from durable records in session two")
    for who in ["p1", "p2"]:
        p.uncover(who)
        assert p.view["selectedSpells"]
        items = p.view["pack"]["items"]
        if who == "p1":
            assert [(i["instanceId"], i["id"]) for i in items] == [(p.item, "weapon:dagger")]
            assert "purseCp" not in p.view
        else:
            assert not items and p.view["purseCp"] == 4800
    check_title(p, "p1")
    p.say("Кто продал мне кинжал и за сколько я его купил?", "QUESTION")
    assert "Лея" in p.view["answer"]["reply"] and "200 медных" in p.view["answer"]["reply"]
    p.mark(22, "PASS", "Same purchase, seller, original buyer, single current owner, balance and two sheets restored")
    calls = len(p.model.calls)
    p.say("Ян, что ты знаешь о помощи у двора?", "QUESTION")
    assert p.model.calls[calls:] == ["ACCOUNT_REVIEW", "GM"], "Named aid question source sequence"
    assert "рассыпанную кладь" in p.view["answer"]["reply"]
    walk(p, "Возвращаемся на площадь.", "Рыночная набережная", "Площадь")
    assert [r["person"] for r in p.view["people"]] == ["Эрн"]
    calls = len(p.model.calls)
    p.say("Эрн, что ты знаешь о помощи у двора?", "QUESTION")
    assert p.model.calls[calls:] == ["ACCOUNT_REVIEW", "GM"], "Uninvolved witness question source sequence"
    assert "нет личного свидетельства" in p.view["answer"]["reply"] and "кладь" not in p.view["answer"]["reply"]
    check_aid(p)
    check_title(p, "p1")
    assert p.model.calls.count("ARCHITECT") == 3 and p.model.place_memory == [True, True]
    p.mark(23, "PASS", "Beneficiary remembers, uninvolved resident in previous district does not, original route reused")
    p.say("Теперь хотим узнать, что случилось с рекой.", "FOLLOW", "CENTRAL")
    assert stored(p.folder)[1]["base"]["story"]["history"][-1]["hero"]["kind"] == "FOLLOW"
    reports = place_reports(p)
    assert len(reports) == 3 and [r[3] for r in reports] == ["BEFORE", "BEFORE", "RETURN"]
    assert reports[1][1:] == ("resident:opening:" + p.market.split(":")[1], p.market, "BEFORE", -717, MARKET_ACCOUNT, "")
    assert reports[-1] == ("report:" + p.returned["operation"], "resident:opening", "place:opening", "RETURN",
                           p.view["minute"], RETURN_CHANGE, RETURN_OPPORTUNITY)
    assert p.model.calls.count("ARCHITECT") == 3
    p.resume()
    p.mark(24, "PASS", "Stable opening revisited after refusal and one-hour rest; one witness-bound public change/opportunity persisted on final agreement, visible on arrival and next GM context, replay safe")
    hire(p)
    assert sorted(p.report) == list(range(1, 26))


def service_objects(p):
    with closing(shared["database"](p.folder)) as db:
        rows = db.execute("SELECT object_key,kind,parent_key,revision,state FROM campaign_object_trail "
                          "WHERE kind IN ('SERVICE_CONTACT','HIRE') ORDER BY revision,ordinal").fetchall()
    return [(key, kind, parent, revision, json.loads(state)) for key, kind, parent, revision, state in rows]


def hire(p):
    assert p.view["seat"] == "p2" and p.view["purseCp"] == 4800
    before, calls = stored(p.folder)[1], list(p.model.calls)
    pack, minute = p.view["pack"], p.view["minute"]
    assert not service_objects(p)
    inquiry = p.say(HIRE_WORDS)
    assert p.model.calls == calls + ["ACTIVITY", "ARCHITECT"]
    contact = "service:" + inquiry["operation"]
    quote = dict(kind="HIRE", contact=contact, witness="Эрн", person=HIRE_PERSON, work=HIRE_WORK,
                 asset=HIRE_ASSET, rate="SKILLED", priceCp=200)
    assert p.view["activity"] == quote, "Step 25 requires a typed service quote from the actual witness"
    expected = [(contact, "SERVICE_CONTACT", "resident:opening", inquiry["expected"] + 1,
                 dict(client="hero:p2", person=HIRE_PERSON, work=HIRE_WORK, asset=HIRE_ASSET, rate="SKILLED"))]
    assert service_objects(p) == expected
    p.resume(inquiry)
    assert p.view["purseCp"] == 4800 and p.view["pack"] is None and p.view["minute"] == minute
    during = stored(p.folder)[1]
    for key in ("equipped", "pack", "market"):
        assert during.get(key) == before.get(key), ("Step 25 changed holdings before approval", key)
    cancelled = p.step("CANCEL")
    p.resume(cancelled)
    assert p.view["activity"] is None and service_objects(p) == expected
    assert p.view["purseCp"] == 4800 and p.view["pack"] == pack and p.view["minute"] == minute
    retry = p.say(HIRE_WORDS)
    p.resume(retry)
    assert p.view["activity"] == quote and service_objects(p) == expected
    assert p.model.calls == calls + ["ACTIVITY", "ARCHITECT", "ACTIVITY"]
    p.reject("CONFIRM", contact=contact, priceCp=1)
    accepted = p.lost_response("CONFIRM", contact=contact, priceCp=200)
    assert p.view["activity"] is None and p.view["purseCp"] == 4600
    assert p.view["pack"] == pack and p.view["minute"] == minute
    expected.append(("hire:" + accepted["operation"], "HIRE", contact, accepted["expected"] + 1,
                     dict(minute=minute, priceCp=200)))
    assert service_objects(p) == expected
    p.reject("CONFIRM", contact=contact, priceCp=200)
    receipt_calls = list(p.model.calls)
    question = p.say(HIRE_QUESTION, "QUESTION")
    assert p.model.calls == receipt_calls + ["ACCOUNT_REVIEW", "GM"]
    answer = p.view["answer"]
    assert answer["kind"] == "ANSWER" and answer["development"] == ""
    assert all(part in answer["reply"] for part in (HIRE_PERSON, HIRE_WORK, HIRE_ASSET, "200", "1440"))
    assert p.view["purseCp"] == 4600 and p.view["pack"] == pack and p.view["minute"] == minute
    p.resume(question)
    after = stored(p.folder)[1]
    for key in ("actors", "residents", "party", "journey", "equipped", "market", "pack"):
        assert after.get(key) == before.get(key), ("Step 25 changed unrelated state", key)
    assert service_objects(p) == expected
    check_title(p, "p1")
    p.mark(25, "PASS", "Witness-bound boat operator quote, decline/retry keeps one contact; confirmed one-day hire debits 200 CP once, same private receipt after fresh JVM/replay, no equipment/time change")


def main():
    home, root = (Path(p).resolve() for p in sys.argv[1:3])
    root.mkdir(mode=0o700)
    model = HTTPServer(("127.0.0.1", 0), Provider)
    model.calls = []
    model.place_memory = []
    model.witness_reviews = []
    threading.Thread(target=model.serve_forever, daemon=True).start()
    try:
        env = dict(os.environ, AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-tides",
                   AETHERION_STORY_METRICS="1", AETHERION_RECALL="0")
        for name in ("AETHERION_AI_KEY_FILE", "AETHERION_JEV_CONFIG"):
            env.pop(name, None)
        p = Tides(home, root, env, model)
        p.report, p.metrics = {}, []
        first(p)
        conflict(p)
        second(p)
        assert len(p.metrics) == len(model.calls)
        rows = [p.report[i] for i in sorted(p.report)]
        data = dict(provider="SCRIPTED", scope="SERVER_CLI", steps=rows, roles=model.calls, metrics=p.metrics,
                    aid=dict(instanceId="aid:" + p.aid["operation"], revision=p.aid["expected"] + 1, place=p.market),
                    purchase=dict(instanceId=p.item, revision=p.purchase_revision, priceCp=200, buyer="p2", current="p1"))
        (root / "tides.json").write_text(json.dumps(data, indent=2) + "\n")
        print("Finished", len(rows), "steps,", len(model.calls), "model calls.")
    finally:
        model.shutdown()
        model.server_close()


if __name__ == "__main__":
    main()
