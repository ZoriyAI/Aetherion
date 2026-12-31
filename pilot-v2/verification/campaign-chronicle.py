#!/usr/bin/env python3
"""Public chronicle packaged CLI proof: SCRIPTED provider, real JVM/SQLite.
Usage: python3 -B campaign-chronicle.py DIST_HOME NEW_EVIDENCE_DIRECTORY
Every request starts a new JVM. No save edits, Gradle, home server or human acceptance.
Existing evidence directories are refused; requests, saves and failure evidence retained.
"""
import hashlib
import importlib.util
import json
import os
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("chronicle_facts", Path(__file__).with_name("campaign-personal-facts.py"))
facts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(facts)
history, tides = facts.history, facts.tides


MIXED = "Что мы делали по порядку и какие результаты описал ведущий после каждого действия?"
RESULTS = "Перечисли только наблюдения ведущего после каждого из наших трёх действий."
SEQUENCE_QUESTION = "Как мы по порядку расставляли знаки у фонаря перед перерывом?"
SEQUENCE_REQUESTS = (SEQUENCE_QUESTION, MIXED, RESULTS)
OBSERVATION = "С чего мы начали разметку и что потом заметил ведущий у фонаря?"
DISPUTED_QUESTION = "Напомни дословно, как мы ставили метки до перерыва."
PLACEMENTS = {
    7: "Ставлю одну метку у основания фонаря.",
    8: "Справа от первой ставлю вторую метку.",
    9: "Между двумя метками кладу белую ленту.",
}


def sequence_offer(context):
    rows = context["publicChronology"][-3:]
    assert [row["hero"]["words"] for row in rows] == list(PLACEMENTS.values())
    first, last = (rows[index]["wordsKey"].removeprefix("WORDS_") for index in (0, -1))
    key = f"SPAN_{first}_{last}"
    assert key in context["quoteSpans"], "Missing public sequence"
    return dict(kind=key, reply="Вторая метка поверх первой.", development="")


class Provider(history.Provider):
    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            schema = request["response_format"]["json_schema"]
            role = schema["name"]
            self.server.calls.append(role)
            context = json.loads(request["messages"][1]["content"])
            current = context.get("current")
            words = current.get("words") if isinstance(current, dict) else current
            if role == "GM" and words == self.server.public_words:
                answer = dict(kind="SCENE", reply=self.server.public_reply, development=self.server.public_development)
            elif role == "ACCOUNT_REVIEW" and words == DISPUTED_QUESTION:
                choices = schema["schema"]["properties"]["source"]["enum"]
                if "PRESENT" in choices:
                    answer = tides.witness_source(context, schema, words, source="PAST")
                else:
                    answer = tides.witness_source(context, schema, words, stage="CONFIRM", source="OTHER")
            elif role == "GM" and words == DISPUTED_QUESTION:
                assert context["quoteOnly"] and "newsTopics" not in context and "witness" not in context
                assert set(context) == {"quoteOnly", "current", "quoteKeys", "quoteSpans", "selections"}
                keys = [key for key in context["quoteSpans"]
                        if all(text in context["selections"][key] for text in PLACEMENTS.values())
                        and context["selections"][key].count(" — «") == 3]
                assert len(keys) == 1
                assert context["selections"][keys[0]].startswith("[count=3; rows=")
                answer = dict(kind=keys[0], reply="", development="")
            elif role == "GM" and words == OBSERVATION:
                reports = {row["replyKey"]: row["gm"]["reply"]
                           for row in context["publicChronology"] if "replyKey" in row}
                assert context["reports"] == reports and all("PRIVATE_" not in text for text in reports.values())
                rows = context["publicChronology"][-3:]
                first = rows[0]["wordsKey"].removeprefix("WORDS_")
                last = rows[-1]["replyKey"].removeprefix("REPLY_")
                key = f"OBS_{first}_{last}"
                assert key in context["observations"] and key in schema["schema"]["properties"]["kind"]["enum"]
                other = key.rsplit("_", 1)[0] + "_" + rows[1]["replyKey"].removeprefix("REPLY_")
                assert other in context["observations"]
                answer = dict(kind=other, reply="Сейчас фонарь погас.", development="")
            elif role == "ACCOUNT_REVIEW" and words in (OBSERVATION, *SEQUENCE_REQUESTS) and "evidence" in schema["schema"]["properties"]:
                reports = {
                    f"E{index}": f"[{(index+1)//2}.{'reply' if index%2 else 'development'}] {text}"
                    for index, text in enumerate(
                        (text for number in (7, 8, 9) for text in (
                            f"У фонаря замечен открытый знак {number}.",
                            f"Жители обсуждают знак {number}.",
                        )), start=1
                    )
                }
                assert set(context) == {"current", "reports"} and context["reports"] == reports
                assert schema["schema"]["properties"]["evidence"]["items"]["enum"] == list(reports)
                if words == OBSERVATION:
                    answer = dict(evidence=["E5", "E4"])
                else:
                    scope = {SEQUENCE_QUESTION: "DECLARATIONS", MIXED: "BOTH", RESULTS: "RESULTS"}[words]
                    assert scope in schema["schema"]["properties"]["scope"]["enum"]
                    answer = dict(scope=scope, evidence=[] if words == SEQUENCE_QUESTION else ["E5", "E1", "E3"])
            elif role == "GM" and words in SEQUENCE_REQUESTS:
                answer = sequence_offer(context)
            elif role == "ACCOUNT_REVIEW" and words in (OBSERVATION, *SEQUENCE_REQUESTS, "PRIVATE_QUESTION: Что слышно за окном?"):
                answer = tides.witness_source(context, schema, words)
            elif role == "GM" and words == "PRIVATE_QUESTION: Что слышно за окном?":
                answer = dict(kind="ANSWER", reply="PRIVATE_ANSWER: слышен дождь.", development="")
            else:
                answer = facts.respond(self.server, role, context)
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted chronicle provider failed"
            self.send_response(500)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Chronicle(facts.Facts):
    def page(self, page=1):
        return dict(gameId=self.response["gameId"], seat=self.view["seat"], expected=self.view["revision"], chroniclePage=page)

    def public(self, number):
        words = PLACEMENTS.get(number, f"Открытый шаг {number}: осматриваю фонарь у городской доски.")
        reply = f"У фонаря замечен открытый знак {number}."
        development = f"Жители обсуждают знак {number}."
        self.model.public_words, self.model.public_reply, self.model.public_development = words, reply, development
        seat, calls = self.view["seat"], len(self.model.calls)
        self.say(words)
        assert len(self.model.calls) > calls, "Public exchange did not use the scripted model"
        source = tides.stored(self.folder)[1]["base"]["story"]["history"][-1]
        assert source["hero"]["kind"] == "FREE" and source["gm"]["kind"] == "SCENE", source
        assert source["hero"]["words"] == words and source["hero"]["seat"] == seat
        assert source["gm"]["reply"] == reply and source["gm"]["development"] == development
        self.public_rows.append(dict(number=number, seat=seat, words=words, reply=reply, development=development))


def expected(p, page=1):
    rows = list(reversed(p.public_rows))
    return dict(page=page, pages=(len(rows) + 5) // 6, total=len(rows), entries=rows[(page - 1) * 6:page * 6])


def pages(p):
    assert p.view["chronicleLog"] == expected(p), (p.view.get("chronicleLog"), expected(p))
    # A JVM started under a plain C locale must still emit lossless UTF-8 protocol bytes.
    original = p.env
    try:
        p.env = dict(original, LANG="C", LC_ALL="C")
        assert p.read_only(p.page()) == p.response, "Locale damaged the Russian chronicle"
    finally:
        p.env = original
    combined = []
    for page in range(1, expected(p)["pages"] + 1):
        reply = p.read_only(p.page(page))
        assert reply == dict(p.response, view=dict(p.view, chronicleLog=expected(p, page))), "Wrong page or unrelated projection changed"
        assert p.read_only(p.page(page)) == reply, "Restart changed page"
        combined.extend(reply["view"]["chronicleLog"]["entries"])
    assert combined == list(reversed(p.public_rows)), "Missing, duplicate or renumbered exchange"
    encoded = json.dumps(combined, ensure_ascii=False)
    assert all(marker not in encoded for marker in ("PRIVATE_AID", "PRIVATE_QUESTION", "PRIVATE_ANSWER", "куплю"))
    assert p.read_only({}) == p.response, "Page selection persisted through restart"
    assert p.read_only(dict(gameId=p.response["gameId"])) == p.response


def negatives(p):
    good = p.page(2)
    for key in good:
        p.read_only({k: v for k, v in good.items() if k != key}, 400)
    for value in (0, -1, 3, "2", True, None, 1.0, {}, [], 2**63 - 1):
        p.read_only(dict(good, chroniclePage=value), 400)
    for key, value in (("servicePage", 1), ("activePage", 1), ("factPage", 1),
                       ("operation", "f" * 32), ("verb", "CONTINUE"), ("input", {}), ("extra", True)):
        p.read_only(dict(good, **{key: value}), 400)
    for key in ("expected", "seat", "gameId"):
        for value in (True, None, 1.0, {}, []):
            p.read_only(dict(good, **{key: value}), 400)
    p.read_only(dict(good, expected="1"), 400)
    p.read_only(dict(good, expected=-1), 400)
    p.read_only(dict(good, seat="p5"), 400)
    p.read_only(dict(good, gameId="other-game"), 400)
    p.read_only(dict(good, seat="p2"), 409)
    p.read_only(dict(good, expected=good["expected"] - 1), 409)
    p.read_only(dict(good, gameId="f" * 32), 409)


def setup(p):
    heroes = [dict(seat=s, character=n, basis=b, skin=None) for s, n, b in
              (("p1", "Ари", "BARD"), ("p2", "Бран", "WIZARD"))]
    p.step("CREATE", starter="p1", heroes=heroes, premise=tides.PREMISE)
    assert p.view["phase"] == "DRAFT" and "chronicleLog" not in p.view
    p.read_only(p.page(), 409)
    p.step("ACCEPT")
    for seat, spell, skills in (("p1", tides.WORD, ["PERCEPTION", "PERSUASION", "INSIGHT"]),
                                ("p2", tides.BOLT, ["ARCANA", "HISTORY"])):
        p.uncover(seat)
        if seat == "p2":
            assert not p.view.get("sheet") and p.view["chronicleLog"] == expected(p)
        p.step("SHEET", **tides.SHEET, classSkills=skills, spells=[spell], backgroundGold=True)
        if seat == "p1":
            assert "chronicleLog" not in p.view
            p.read_only(p.page(), 400)
            p.public(1)
    p.uncover("p1")
    for number in range(2, 5):
        p.public(number)
    before = expected(p)
    facts.aid(p, "OPENING", "Эрн", "PRIVATE_AID: Эрн, помогаю сверить бумаги у доски.")
    assert p.view["chronicleLog"] == before, "Private aid changed public numbering"
    facts.purchase(p, "OPENING", "Эрн")
    assert p.view["chronicleLog"] == before, "Private purchase changed public numbering"
    p.say("PRIVATE_QUESTION: Что слышно за окном?", kind="QUESTION")
    assert p.view["answer"]["kind"] == "ANSWER"
    assert p.view["chronicleLog"] == before, "Question entered the scene chronicle"
    for number in range(5, 8):
        p.public(number)
    p.uncover("p2")
    assert p.view["chronicleLog"] == expected(p), "Other seat lost shared public history"
    for number in range(8, 10):
        p.public(number)
    p.uncover("p1")
    assert expected(p)["total"] == 9 and expected(p)["pages"] == 2
    print("Prepared 9 public FREE/SCENE exchanges, 2 private actions and 1 question across 2 heroes", flush=True)


def verify(p):
    pages(p)
    negatives(p)
    stale = p.page(2)
    sessions = {row[1] for row in tides.stored(p.folder)[0]}
    p.resume(p.step("CONTINUE"))
    assert len({row[1] for row in tides.stored(p.folder)[0]}) == len(sessions) + 1
    p.read_only(stale, 409)
    trail, saved = tides.stored(p.folder)
    calls = len(p.model.calls)
    p.say(DISPUTED_QUESTION, kind="QUESTION")
    assert p.model.calls[calls:] == ["ACCOUNT_REVIEW", "ACCOUNT_REVIEW", "GM"]
    quoted = p.view["answer"]
    p.say(SEQUENCE_QUESTION, kind="QUESTION")
    assert quoted == p.view["answer"]
    after, updated = tides.stored(p.folder)
    assert len(after) == len(trail) + 2 and after[-1][-1] == trail[-1][-1]
    assert saved["base"]["story"] == updated["base"]["story"]
    assert p.view["answer"]["kind"] == "ANSWER"
    authored = " ".join(f"{hero} — «{words}»" for hero, words in zip(("Ари", "Бран", "Бран"), PLACEMENTS.values()))
    assert p.view["answer"]["reply"] == "Заявки героев по порядку: " + authored
    p.say(OBSERVATION, kind="QUESTION")
    assert p.view["answer"]["reply"] == (
        f"Заявка: Ари — «{PLACEMENTS[7]}» Записи ведущего: «Жители обсуждают знак 8.» "
        "«У фонаря замечен открытый знак 9.» Сейчас всё может быть иначе."
    )
    observed, restored = tides.stored(p.folder)
    assert len(observed) == len(after) + 1 and observed[-1][-1] == after[-1][-1]
    assert saved["base"]["story"] == restored["base"]["story"]
    for question in (MIXED, RESULTS):
        p.say(question, kind="QUESTION")
        text = p.view["answer"]["reply"]
        offsets = [text.index(f"У фонаря замечен открытый знак {n}.") for n in (7, 8, 9)]
        assert offsets == sorted(offsets) and "Вторая метка поверх первой" not in text
        assert "PRIVATE_" not in text and "E5" not in text
        if question == MIXED:
            assert "Ари" in text and "Бран" in text and all(words in text for words in PLACEMENTS.values())
        else:
            assert all(words not in text for words in PLACEMENTS.values())
    final, replay = tides.stored(p.folder)
    assert len(final) == len(observed) + 2 and final[-1][-1] == trail[-1][-1]
    assert saved["base"]["story"] == replay["base"]["story"]
    assert p.view["chronicleLog"] == expected(p)
    pages(p)
    stale = p.page(2)
    p.step("PASS", next="p2")
    assert set(p.view) == {"phase", "seat", "revision"} and p.view["phase"] == "HANDOFF"
    p.read_only(p.page(), 409)
    p.read_only(stale, 409)
    p.uncover()
    assert "Заявки героев по порядку" not in json.dumps(p.view, ensure_ascii=False)
    assert "Записи ведущего:" not in json.dumps(p.view, ensure_ascii=False)
    pages(p)
    p.read_only(dict(p.page(), seat="p1"), 409)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700)
    (root / "tmp").mkdir(mode=0o700)
    model = HTTPServer(("127.0.0.1", 0), Provider)
    model.calls, model.failures, model.words, model.action, model.forbidden = [], [], "", None, []
    model.public_words, model.duty = "", False
    threading.Thread(target=model.serve_forever, daemon=True).start()
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
    env.update(AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-public-chronicle",
               AETHERION_STORY_METRICS="1", AETHERION_RECALL="0", HOME=str(root),
               JAVA_OPTS=f'-Djava.io.tmpdir="{root / "tmp"}" -Duser.home="{root}"')
    p = Chronicle(home, root / "save", env, model)
    p.metrics, p.reads, p.facts, p.public_rows = [], [], [], []
    report = dict(provider="SCRIPTED", scope="SERVER_CLI", status="FAILED", distribution=str(home),
                  jars={f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted((home / "lib").glob("*.jar"))})
    try:
        setup(p)
        verify(p)
        assert not model.failures, model.failures
        report["status"] = "PASS"
        print("PASS: exact shared chronicle pages, private exclusion, JVM restart, continuation, inert rejected reads", flush=True)
    except Exception as error:
        report["failure"] = type(error).__name__ + ": " + str(error)
        raise
    finally:
        model.shutdown()
        model.server_close()
        report.update(roles=model.calls, providerFailures=model.failures, reads=p.reads, metrics=p.metrics,
                      publicEntries=p.public_rows, privateFacts=p.facts,
                      databaseSha256=history.fingerprint(p.folder), lastResponse=p.response)
        (root / "chronicle.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
