"""ADR-0063 packaged-server smoke; synthetic provider, no browser/human acceptance.
Usage: python3 -B campaign-commission.py DIST TIDES_SAVE NEW_OUTPUT
TIDES_SAVE must be retained campaign-tides.py output after step 25 (p2 hire).
NEW_OUTPUT is explicit and must not exist; existing evidence is never overwritten.
Every command launches bin/server-app in a fresh JVM. Source main/WAL stay intact.
"""

import hashlib
import importlib.util
import json
import os
import sqlite3
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("commission_tides", Path(__file__).with_name("campaign-tides.py"))
tides = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tides)
WORDS = "Мира, переправь для Эрна одного посетителя к ближнему причалу без риска и вернись."
QUESTION = "Что с моим поручением нанятому исполнителю?"
WITNESS = "Эрн, какая помощь была тебе оказана?"


def assignment(server, context):
    assert set(context) == {"serviceAssignment", "place", "current", "workers", "recipients"}
    assert context["serviceAssignment"] is True and context["current"] == WORDS
    assert context["place"] == "Площадь"
    worker = context["workers"]["W1"]
    assert worker == dict(person=tides.HIRE_PERSON, work=tides.HIRE_WORK, asset=tides.HIRE_ASSET,
                          remainingMinutes=1440)
    assert context["recipients"] == {"OPENING": dict(person="Эрн", need="Сверить список лодок")}
    if server.mode in ("READY", "BAD"):
        return dict(scope="LOCAL_DUTY", worker="W1" if server.mode == "READY" else "W999",
                    recipient="OPENING", minutes="10", reply="")
    return dict(scope=server.mode, worker="", recipient="", minutes="", reply="Уточним условия просьбы.")


def respond(server, role, context, schema=None):
    if role == "ACCOUNT_REVIEW" and context.get("current") in (QUESTION, WITNESS):
        return tides.witness_source(context, schema, context["current"])
    if role == "ACTIVITY" and context["current"] == WORDS:
        assert "WORK" in context["activities"]
        assert context["workers"] == {"W1": dict(person=tides.HIRE_PERSON, work=tides.HIRE_WORK)}
        assert "beneficiaries" in context and "purseCp" not in context
        return dict(kind="WORK", reply="")
    if role == "GM" and context.get("serviceAssignment"):
        return assignment(server, context)
    if role == "GM" and context["current"]["words"] in (QUESTION, WITNESS):
        assert "newsTopics" not in context, "NEWS_TOPICS_AFTER_OTHER"
        assert "purseCp" not in context
        encoded = json.dumps(context, ensure_ascii=False)
        assert WORDS not in encoded, "Private commission words reached question model"
        if context["current"]["words"] == QUESTION:
            assert "MY_WORK" in context["serviceTopics"]
            return dict(kind="MY_WORK", reply="", development="")
        assert all(part not in encoded for part in (tides.HIRE_PERSON, tides.HIRE_WORK, tides.HIRE_ASSET))
        assert "ASK_OPENING" in context["memoryTopics"]
        assert context["localServices"] == [dict(person="Эрн", minute=server.completed)]
        server.public_checked = True
        return dict(kind="ASK_OPENING", reply="", development="")
    return tides.respond(role, context, schema)


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        role = schema["name"]
        self.server.calls.append(role)
        try:
            answer = respond(self.server, role, json.loads(request["messages"][1]["content"]), schema)
            data = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            data = b"Scripted provider assertion failed"
            self.send_response(500)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def objects(p):
    with tides.shared["database"](p.folder) as db:
        rows = db.execute("SELECT object_key,kind,parent_key,revision,state FROM campaign_object_trail "
                          "WHERE kind IN ('WORK_ORDER','WORK_RESULT') ORDER BY revision,ordinal").fetchall()
        assert not db.execute("SELECT basis FROM campaign_object_trail WHERE kind IN ('WORK_ORDER','WORK_RESULT') "
                              "AND basis IS NOT NULL").fetchall()
        trace = Path(__file__).with_name("campaign-work-trace.sql").read_text(encoding="utf-8")
        records = db.execute(trace, {"game": p.response["gameId"]}).fetchall()
        assert [item[-1] for item in records] == ([] if not rows else ["RUNNING" if len(rows) == 1 else "DONE"])
        assert not db.execute(trace, {"game": "unknown"}).fetchall()
    return [(key, kind, parent, revision, json.loads(state)) for key, kind, parent, revision, state in rows]


def invariant(p, before):
    current = tides.stored(p.folder)[1]
    for key in ("actors", "residents", "party", "journey", "equipped", "market", "pack", "services", "minute"):
        assert current.get(key) == before.get(key), ("Unrelated state changed", key)


def propose(p):
    before, calls = tides.stored(p.folder)[1], list(p.model.calls)
    cmd = p.say(WORDS)
    assert p.model.calls == calls + ["ACTIVITY", "GM"]
    quote = dict(kind="WORK", hire=p.hire, person=tides.HIRE_PERSON, work=tides.HIRE_WORK,
                 recipient="resident:opening", beneficiary="Эрн", words=WORDS, minutes=10)
    assert p.view["activity"] == quote
    p.resume(cmd)
    invariant(p, before)
    assert not objects(p)
    return quote


def negative(p):
    for mode in ("UNCLEAR", "REFUSE", "RISK", "BAD"):
        p.model.mode = mode
        before, calls = tides.stored(p.folder), list(p.model.calls)
        if mode == "BAD":
            cmd = p.command("SPEAK", line=dict(seat="p2", kind="FREE", thread=None, words=WORDS), confirmed=True)
            p.call(cmd, 503)
            assert tides.stored(p.folder) == before
        else:
            p.say(WORDS)
            assert p.view["activity"] is None and not objects(p)
            invariant(p, before[1])
        assert p.model.calls == calls + ["ACTIVITY", "GM"]
        p.resume()
    p.model.mode = "READY"
    quote = propose(p)
    p.resume(p.step("CONTINUE"))
    assert p.view["activity"] == quote and not objects(p)
    p.resume(p.step("CANCEL"))
    assert p.view["activity"] is None and not objects(p)
    propose(p)
    exact = dict(hire=p.hire, recipient="resident:opening", minutes=10)
    for forged in (dict(hire="hire:" + "f" * 32), dict(recipient="resident:second"), dict(minutes=1),
                   dict(minutes="10"), dict(priceCp=0), dict(words="Другое поручение")):
        p.reject("CONFIRM", **dict(exact, **forged))
    p.reject("CONFIRM", seat="p1", **exact)
    p.resume(p.step("CANCEL"))
    return exact


def execute(p, exact):
    before = tides.stored(p.folder)[1]
    propose(p)
    cmd = p.lost_response("CONFIRM", **exact)
    start = p.view["minute"]
    running = dict(person=tides.HIRE_PERSON, beneficiary="Эрн", work=tides.HIRE_WORK,
                   status="RUNNING", remainingMinutes=10)
    assert p.view["activity"] is None and p.view["lastWork"] == running
    expected = [("work:" + cmd["operation"], "WORK_ORDER", p.hire, cmd["expected"] + 1,
                 dict(recipient="resident:opening", minute=start, minutes=10))]
    assert objects(p) == expected
    invariant(p, before)
    p.reject("CONFIRM", **exact)
    calls = len(p.model.calls)
    p.say(QUESTION, "QUESTION")
    assert p.model.calls[calls:] == ["ACCOUNT_REVIEW", "GM"], "Commission question source sequence"
    assert p.view["lastWork"] == running and not p.view["answer"]["development"]
    p.resume()
    assert objects(p) == expected and p.view["minute"] == start
    p.say("Устраиваю короткий отдых.")
    assert p.view["minute"] == start and objects(p) == expected
    rest = p.lost_response("CONFIRM")
    assert p.view["minute"] == start + 60
    assert p.view["lastWork"] == dict(running, status="DONE", remainingMinutes=0)
    expected.append(("result:" + cmd["operation"], "WORK_RESULT", "work:" + cmd["operation"],
                     rest["expected"] + 1, dict(minute=start + 10, status="DONE")))
    assert objects(p) == expected
    assert p.view["purseCp"] == 4600 and p.view["lastHire"]["remainingMinutes"] == 1380
    p.model.completed = start + 10
    p.resume(p.step("REST_FINISH"))
    assert objects(p) == expected and p.view["minute"] == start + 60
    return expected


def privacy(p, expected):
    p.resume(p.step("PASS", next="p1"))
    assert p.view == dict(phase="HANDOFF", seat="p1", revision=p.view["revision"])
    p.reject("SPEAK", line=dict(seat="p1", kind="QUESTION", thread=None, words=WITNESS), confirmed=False)
    p.resume(p.step("REVEAL"))
    assert "lastWork" not in p.view and "lastHire" not in p.view
    calls = len(p.model.calls)
    p.say(WITNESS, "QUESTION")
    assert p.model.calls[calls:] == ["ACCOUNT_REVIEW", "GM"], "Commission witness question source sequence"
    reply = p.view["answer"]["reply"]
    assert "Эрн" in reply and "помощ" in reply.lower()
    assert all(part not in reply for part in (WORDS, tides.HIRE_PERSON, tides.HIRE_WORK, tides.HIRE_ASSET, "200", "Бран"))
    assert p.model.public_checked
    p.resume()
    p.uncover("p2")
    calls = len(p.model.calls)
    p.say(QUESTION, "QUESTION")
    assert p.model.calls[calls:] == ["ACCOUNT_REVIEW", "GM"], "Completed commission question source sequence"
    assert p.view["lastWork"]["status"] == "DONE" and p.view["purseCp"] == 4600
    p.resume()
    assert objects(p) == expected


def fingerprints(folder):
    return {name: hashlib.sha256((folder / name).read_bytes()).hexdigest()
            for name in ("campaign.sqlite", "campaign.sqlite-wal") if (folder / name).is_file()}


def prepare(home, source, root):
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    before = tides.stored(source)
    assert before[1]["services"]["contracts"] and not before[1].get("commissions")
    root.mkdir(mode=0o700)
    save = root / "save"
    save.mkdir(mode=0o700)
    with tides.shared["database"](source) as src, sqlite3.connect(save / "campaign.sqlite") as dst:
        src.backup(dst)
    assert tides.stored(save) == before
    (root / "tmp").mkdir(mode=0o700)
    return save


def main():
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    home, source, root = (Path(arg).resolve() for arg in sys.argv[1:])
    original = fingerprints(source)
    save = prepare(home, source, root)
    model = HTTPServer(("127.0.0.1", 0), Provider)
    model.calls, model.failures, model.mode, model.public_checked = [], [], "READY", False
    threading.Thread(target=model.serve_forever, daemon=True).start()
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
    env.update(AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-commission",
               AETHERION_STORY_METRICS="1", AETHERION_RECALL="0", HOME=str(root),
               JAVA_OPTS=f'-Djava.io.tmpdir="{root / "tmp"}" -Duser.home="{root}"')
    p = tides.Tides(home, save, env, model)
    p.metrics = []
    report = dict(provider="SCRIPTED", scope="SERVER_CLI", status="FAILED")
    try:
        p.response = p.call({})
        assert p.view["seat"] == "p2" and p.view["purseCp"] == 4600
        assert p.view["lastHire"]["remainingMinutes"] == 1440 and not objects(p)
        p.hire = "hire:" + tides.stored(save)[1]["services"]["contracts"][-1]["operation"]
        expected = execute(p, negative(p))
        privacy(p, expected)
        assert not model.failures and fingerprints(source) == original
        report.update(status="PASS", objects=expected, sourceSha256=original)
        print("PASS: commission refusal/cancel/replay, delayed completion, restart, handoff/privacy")
    finally:
        model.shutdown()
        model.server_close()
        report.update(roles=model.calls, providerFailures=model.failures, metrics=p.metrics)
        (root / "commission.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
