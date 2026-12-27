#!/usr/bin/env python3
"""ADR-0065 packaged CLI proof: SCRIPTED provider, real JVM/SQLite, no human acceptance.
Usage: python3 -B verification/campaign-personal-facts.py DIST NEW_EVIDENCE_DIR
Run from pilot-v2. Never edits saves; refuses an existing evidence directory.
Retains an eight-fact PLAY backup before handoff, suitable for a separate HTTP proof.
"""
import hashlib
import importlib.util
import json
import os
import sqlite3
import sys
import threading
from pathlib import Path
from http.server import HTTPServer

spec = importlib.util.spec_from_file_location("personal_history", Path(__file__).with_name("campaign-service-history.py"))
history = importlib.util.module_from_spec(spec)
spec.loader.exec_module(history)
tides = history.tides


def respond(model, role, context):
    if role == "ACTIVITY" and model.action and context["current"] == model.words:
        kind, reply = model.action
        assert kind in context["activities"], (kind, context["activities"])
        if kind.startswith("BUY_"):
            assert reply in context["vendors"][kind]["items"]
        if kind.startswith("AID_"):
            assert context["beneficiaries"][kind]["person"] == model.person
        return dict(kind=kind, reply=reply)
    if role == "ARCHITECT" and context.get("placeReturn"):
        assert context["place"] == "Площадь"
        assert context["returnResidents"] == {"OPENING": dict(person="Эрн", need="Сверить список лодок")}
        return dict(witness="OPENING", change="Эрн повесил новый лист у доски.", opportunity="Можно прочесть новый лист.")
    return history.respond(model, role, context)


class Provider(history.Provider):
    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        self.server.calls.append(schema["name"])
        try:
            context = json.loads(request["messages"][1]["content"])
            encoded = json.dumps(context, ensure_ascii=False)
            assert all(words not in encoded for words in self.server.forbidden), "Foreign original aid words leaked to model"
            answer = respond(self.server, schema["name"], context)
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted personal facts provider failed"
            self.send_response(500)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Facts(history.History):
    def call(self, payload, expected=200):
        facts = getattr(self, "facts", [])
        self.model.forbidden = [row["words"] for seat, _, row in facts
                                if seat != self.view.get("seat") and row["kind"] == "AID"]
        data = super().call(payload, expected)
        view = data.get("view")
        if view:
            encoded = json.dumps(view, ensure_ascii=False)
            for seat, _, row in facts:
                if seat != view["seat"] and row["kind"] == "AID":
                    assert row["words"] not in encoded, "Foreign original aid words leaked in ordinary view/recent"
        return data

    def read_only(self, payload, status=200):
        metrics = list(self.metrics)
        reply = super().read_only(payload, status)
        assert self.metrics == metrics, "Page read emitted model metrics"
        return reply

    def page(self, page=1):
        return dict(gameId=self.response["gameId"], seat=self.view["seat"], expected=self.view["revision"], factPage=page)

    def action(self, kind, person, words, reply=""):
        self.model.action, self.model.person, self.model.words = (kind, reply), person, words
        try:
            return self.say(words)
        finally:
            self.model.action = None

    def accepted(self, cmd, row):
        seat = self.view["seat"]
        number = 1 + sum(s == seat for s, _, _ in self.facts)
        self.facts.append((seat, cmd["expected"] + 1, dict(number=number, **row)))


def aid(p, key, person, words, cancel=False):
    old = p.view["minute"], p.view.get("purseCp")
    p.action("AID_" + key, person, words)
    assert p.view["activity"] == dict(kind="AID", person=person, recipient="resident:" + key.lower(), words=words)
    if cancel:
        p.resume(p.step("CANCEL"))
        return
    cmd = p.lost_response("CONFIRM")
    assert (p.view["minute"], p.view.get("purseCp")) == old
    p.accepted(cmd, dict(kind="AID", person=person, place=p.view["world"]["place"], words=words))


def purchase(p, key, person, cancel=False):
    p.action("BUY_" + key, person, person + ", куплю у тебя кинжал.", "weapon:dagger")
    quote = p.view["activity"]
    assert quote == dict(kind="BUY", person=person, seller="resident:" + key.lower(), weapon="weapon:dagger", priceCp=200)
    if cancel:
        p.resume(p.step("CANCEL"))
        return None
    before = p.view["purseCp"]
    cmd = p.lost_response("CONFIRM", seller=quote["seller"], weapon=quote["weapon"], priceCp=quote["priceCp"])
    assert p.view["purseCp"] == before - quote["priceCp"]
    p.accepted(cmd, dict(kind="PURCHASE", person=person, place=p.view["world"]["place"], weapon=quote["weapon"], priceCp=quote["priceCp"]))
    return "item:" + cmd["operation"]


def travel(p, words, origin, target):
    p.uncover("p2")
    old = p.view["minute"]
    p.say(words)
    quote = p.view["activity"]
    assert (quote["from"], quote["to"], quote["feet"], quote["minutes"]) == (origin, target, 900, 3)
    p.resume(p.step("CONFIRM"))
    p.uncover("p1")
    assert p.view["activity"] == quote and p.view["minute"] == old
    p.resume(p.step("CONFIRM"))
    p.uncover("p1")
    assert p.view["world"]["place"] == target and p.view["minute"] == old + 3


def expected(p, page=1):
    rows = [row for seat, _, row in reversed(p.facts) if seat == p.view["seat"]]
    return dict(page=page, pages=(len(rows) + 5) // 6, total=len(rows), entries=rows[(page - 1) * 6:page * 6])


def pages(p):
    assert "factLog" in p.view, "ADR-0065 missing factLog for accepted personal purchases and direct aid"
    assert p.view["factLog"] == expected(p), (p.view["factLog"], expected(p))
    for page in range(1, expected(p)["pages"] + 1):
        response = p.read_only(p.page(page))
        assert response == dict(p.response, view=dict(p.view, factLog=expected(p, page))), "Wrong private fact page or other projection changed"
        assert p.read_only(p.page(page)) == response, "Repeated page read changed result"
    assert p.read_only({}) == p.response, "Page selection persisted"
    assert p.read_only(dict(gameId=p.response["gameId"])) == p.response
    if "serviceLog" in p.view:
        request = dict(gameId=p.response["gameId"], seat=p.view["seat"], expected=p.view["revision"], servicePage=1)
        assert p.read_only(request) == p.response, "Service read did not reset factLog to page one"


def negatives(p):
    good = p.page(2)
    for key in good:
        p.read_only({k: v for k, v in good.items() if k != key}, 400)
    for value in (0, -1, 3, "2", True, None, 1.0, {}, []):
        p.read_only(dict(good, factPage=value), 400)
    for key, value in (("servicePage", 1), ("operation", "f" * 32), ("verb", "CONTINUE"), ("input", {}), ("extra", True)):
        p.read_only(dict(good, **{key: value}), 400)
    for key in ("expected", "seat", "gameId"):
        for value in (True, None, 1.0, {}, []):
            p.read_only(dict(good, **{key: value}), 400)
    p.read_only(dict(good, expected="1"), 400)
    p.read_only(dict(good, gameId="other-game"), 400)
    p.read_only(dict(good, seat="p2"), 409)
    p.read_only(dict(good, expected=good["expected"] - 1), 409)
    p.read_only(dict(good, gameId="f" * 32), 409)


def setup(p):
    heroes = [dict(seat=s, character=n, basis=b, skin=None) for s, n, b in
              (("p1", "Ари", "BARD"), ("p2", "Бран", "WIZARD"))]
    p.step("CREATE", starter="p1", heroes=heroes, premise=tides.PREMISE)
    assert p.view["phase"] == "DRAFT" and "factLog" not in p.view
    p.step("ACCEPT")
    for seat, spell, skills in (("p1", tides.WORD, ["PERCEPTION", "PERSUASION", "INSIGHT"]),
                                ("p2", tides.BOLT, ["ARCANA", "HISTORY"])):
        p.uncover(seat)
        p.step("SHEET", **tides.SHEET, classSkills=skills, spells=[spell], backgroundGold=True)
        assert "factLog" not in p.view
    p.uncover("p1")
    p.read_only(p.page(), 400)
    purchase(p, "OPENING", "Эрн", cancel=True)
    assert "factLog" not in p.view
    aid(p, "OPENING", "Эрн", "Эрн, помогу разложить бумаги, но пока передумал.", cancel=True)
    assert "factLog" not in p.view
    p.gift = purchase(p, "OPENING", "Эрн")
    aid(p, "OPENING", "Эрн", "Эрн, помогаю сверить лодки по списку у площади.")
    history.hire(p, "Мира")
    p.uncover("p2")
    assert "factLog" not in p.view, "Another hero's facts or counters leaked before own actions"
    aid(p, "OPENING", "Эрн", "Эрн, помогаю закрепить список от ветра.")
    travel(p, "Идём на рыночную набережную.", "Площадь", "Рыночная набережная")
    for key, person in (("THIRD", "Лея"), ("OPENING", "Рада"), ("SECOND", "Ян")):
        purchase(p, key, person)
        aid(p, key, person, person + ", помогаю перенести бумаги к рыночным перилам.")
    assert expected(p)["total"] == 8
    p.step("GEAR", action="OFFER", instanceId=p.gift, to="p2")
    p.uncover("p2")
    accepted = p.step("GEAR", action="ACCEPT", instanceId=p.gift)
    p.resume(accepted)
    p.uncover("p2")
    assert p.gift in [item["instanceId"] for item in p.view["pack"]["items"]]
    assert expected(p)["total"] == 1, "Gift incorrectly moved buyer record"
    aid(p, "SECOND", "Ян", "Ян, помогаю собрать рассыпанную кладь у двора.")
    # The market seller still has another weapon: use a different catalogue item.
    p.action("BUY_THIRD", "Лея", "Лея, куплю дубинку.", "weapon:club")
    quote = p.view["activity"]
    assert quote["kind"] == "BUY" and quote["person"] == "Лея" and quote["weapon"] == "weapon:club"
    cmd = p.lost_response("CONFIRM", seller=quote["seller"], weapon=quote["weapon"], priceCp=quote["priceCp"])
    p.accepted(cmd, dict(kind="PURCHASE", person="Лея", place="Рыночная набережная", weapon=quote["weapon"], priceCp=quote["priceCp"]))
    travel(p, "Возвращаемся на площадь.", "Рыночная набережная", "Площадь")
    assert [row["person"] for row in p.view["people"]] == ["Эрн"]
    assert p.gift not in [item["instanceId"] for item in p.view["pack"]["items"]]
    assert expected(p)["total"] == 8 and expected(p)["pages"] == 2
    print("Prepared 2 districts, 2 heroes, 11 personal facts, 2 cancellations and a gift", flush=True)


def play_copy(p, root):
    target = root / "play-save"
    target.mkdir(mode=0o700)
    before = history.fingerprint(p.folder)
    assert p.view["phase"] == "PLAY" and p.view["seat"] == "p1" and expected(p)["pages"] >= 2
    with tides.shared["database"](p.folder) as source, sqlite3.connect(target / "campaign.sqlite") as dest:
        source.backup(dest)
    assert tides.stored(target) == tides.stored(p.folder) and history.fingerprint(p.folder) == before
    (root / "http-play-save.json").write_text(json.dumps(dict(
        provider="SCRIPTED", scope="SYNTHETIC_HTTP_INPUT", save=str(target), gameId=p.response["gameId"],
        seat=p.view["seat"], expected=p.view["revision"], factPages=2, total=8,
        factPageRequest=p.page(2), expectedFactLog=expected(p, 2), databaseSha256=history.fingerprint(target)),
        ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def verify(p, root):
    pages(p)
    negatives(p)
    old = p.page(2)
    sessions = {row[1] for row in tides.stored(p.folder)[0]}
    p.resume(p.step("CONTINUE"))
    assert len({row[1] for row in tides.stored(p.folder)[0]}) == len(sessions) + 1
    p.read_only(old, 409)
    pages(p)
    old_seat = p.page(2)
    p.step("PASS", next="p2")
    assert p.view == dict(phase="HANDOFF", seat="p2", revision=p.view["revision"])
    p.read_only(p.page(), 409)
    p.read_only(old_seat, 409)
    p.uncover()
    pages(p)
    assert expected(p)["total"] == 3
    p.read_only(p.page(2), 400)
    p.read_only(dict(p.page(), seat="p1"), 409)
    p.uncover("p1")
    pages(p)
    other = Facts(p.home, root / "other-game", p.env, p.model)
    other.metrics, other.reads = [], p.reads
    other.step("CREATE", starter="p1", heroes=[dict(seat="p1", character="Ари", basis="BARD", skin=None)], premise=tides.PREMISE)
    assert "factLog" not in other.view and other.response["gameId"] != p.response["gameId"]
    p.read_only(dict(p.page(), gameId=other.response["gameId"]), 409)
    other.read_only(other.page(), 409)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700)
    (root / "tmp").mkdir(mode=0o700)
    model = HTTPServer(("127.0.0.1", 0), Provider)
    model.calls, model.failures, model.words, model.action, model.forbidden = [], [], "", None, []
    threading.Thread(target=model.serve_forever, daemon=True).start()
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
    env.update(AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-personal-facts",
               AETHERION_STORY_METRICS="1", AETHERION_RECALL="0", HOME=str(root),
               JAVA_OPTS=f'-Djava.io.tmpdir="{root / "tmp"}" -Duser.home="{root}"')
    p = Facts(home, root / "save", env, model)
    p.metrics, p.reads, p.facts, p.entries, p.hires, p.contacts = [], [], [], [], {}, {}
    report = dict(provider="SCRIPTED", scope="SERVER_CLI", status="FAILED", distribution=str(home),
                  jars={f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted((home / "lib").glob("*.jar"))})
    try:
        setup(p)
        play_copy(p, root)
        report["httpPlaySave"] = "play-save"
        verify(p, root)
        assert not model.failures
        report["status"] = "PASS"
        print("PASS: private facts, gift ownership, district identity, pages, continuation and inert rejected reads", flush=True)
    except Exception as error:
        report["failure"] = type(error).__name__ + ": " + str(error)
        raise
    finally:
        model.shutdown()
        model.server_close()
        report.update(roles=model.calls, providerFailures=model.failures, reads=p.reads, metrics=p.metrics,
                      accepted=p.facts, databaseSha256=history.fingerprint(p.folder), lastResponse=p.response)
        (root / "personal-facts.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
