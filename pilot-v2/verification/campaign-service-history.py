#!/usr/bin/env python3
"""ADR-0064/0067 packaged CLI scenario; synthetic provider, no browser/human acceptance.
Usage: python3 -B campaign-service-history.py <dist-home> <new-evidence-directory>
Creates its own two-hero campaign through server-app --campaign; never edits a save.
Uses adjacent campaign-tides.py helpers. Every request starts a fresh JVM.
Existing output is refused. Saves, request receipts and failure evidence are retained.
"""
import hashlib
import importlib.util
import json
import os
import sqlite3
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from contextlib import closing
from pathlib import Path

spec = importlib.util.spec_from_file_location("history_tides", Path(__file__).with_name("campaign-tides.py"))
tides = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tides)
NAMES = ("Мира", "Дара", "Ина", "Тала", "Сава", "Лада")

def fingerprint(folder):
    """SQLite may create or retire a frame-less WAL when the last reader closes."""
    result = {}
    for path in folder.glob("campaign.sqlite*"):
        if not path.is_file() or path.name == "campaign.sqlite-shm":
            continue
        data = path.read_bytes()
        if path.name == "campaign.sqlite-wal" and not data:
            continue
        result[path.name] = hashlib.sha256(data).hexdigest()
    return result


def respond(model, role, context, schema=None):
    if role == "ACTIVITY" and context["current"] == model.words:
        kind = "WORK" if model.duty else "HIRE_OPENING"
        assert kind in context["activities"]
        return dict(kind=kind, reply="")
    if role == "ARCHITECT" and context.get("serviceInquiry"):
        assert context["witness"] == "Эрн" and context["current"] == model.words
        assert {v["person"] for v in context["contacts"].values()} == model.known
        return dict(kind=model.rate, person=model.person, work="Сверять местные грузовые записи",
                    asset="", reply="")
    if role == "GM" and context.get("serviceAssignment"):
        assert context["current"] == model.words and context["recipients"]["OPENING"]["person"] == "Эрн"
        worker = next(k for k, v in context["workers"].items() if v["person"] == model.person)
        return dict(scope="LOCAL_DUTY", worker=worker, recipient="OPENING", minutes=str(model.minutes), reply="")
    return tides.respond(role, context, schema)

class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        self.server.calls.append(schema["name"])
        try:
            answer = respond(self.server, schema["name"], json.loads(request["messages"][1]["content"]), schema)
            answer = {key: answer[key] for key in schema["schema"]["properties"]}
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Scripted service history provider failed"
            self.send_response(500)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

class History(tides.Tides):
    def call(self, payload, expected=200):
        result = subprocess.run([self.home / "bin/server-app", "--campaign", "data/catalog-v2.sqlite", self.folder],
                                cwd=self.home, env=self.env, input=json.dumps(payload).encode(), capture_output=True,
                                check=True, timeout=60)
        data = json.loads(result.stdout)
        with (self.folder.parent / "requests.jsonl").open("a", encoding="utf-8") as log:
            log.write(json.dumps(dict(save=self.folder.name, request=payload, response=data), ensure_ascii=False) + "\n")
        self.metrics.extend(line for line in result.stderr.decode().splitlines() if line.startswith("STORY_METRICS "))
        assert data["status"] == expected, (payload, expected, data)
        if expected != 200:
            assert data == dict(status=expected, view=None), "Rejected page exposed a stale projection"
        return data

    def read_only(self, payload, status=200):
        state = tides.stored(self.folder)
        before, calls = fingerprint(self.folder), list(self.model.calls)
        data = self.call(payload, status)
        after = fingerprint(self.folder)
        changed = sorted(k for k in before.keys() | after.keys() if before.get(k) != after.get(k))
        assert not changed, f"Read changed SQLite files: {changed}"
        assert tides.stored(self.folder) == state, "Read changed the event trail or campaign snapshot"
        assert self.model.calls == calls, "Read called a model"
        self.reads.append(dict(request=payload, status=status, databaseSha256=before, modelCalls=0))
        return data

    def page(self, page=1):
        return dict(gameId=self.response["gameId"], seat=self.view["seat"], expected=self.view["revision"], servicePage=page)

def hire(p, person, rate="SKILLED", cancel=False):
    p.model.person, p.model.rate, p.model.duty = person, rate, False
    p.model.known = {name for seat, name in p.contacts if seat == p.view["seat"]}
    p.model.words = "Эрн, порекомендуй исполнителя: " + person + "."
    p.say(p.model.words)
    quote = p.view["activity"]
    assert quote["kind"] == "HIRE" and quote["person"] == person
    p.contacts[p.view["seat"], person] = quote["contact"]
    if cancel:
        p.step("CANCEL")
        return
    cmd = p.lost_response("CONFIRM", contact=quote["contact"], priceCp=quote["priceCp"])
    seat = p.view["seat"]
    number = 1 + sum(h["seat"] == seat for h in p.hires.values())
    p.hires[seat, person] = dict(seat=seat, key="hire:" + cmd["operation"], number=number)
    p.entries.append((seat, cmd["expected"] + 1, dict(kind="HIRE", number=number, person=person,
                     work=quote["work"], place="Площадь", minute=p.view["minute"], priceCp=quote["priceCp"])))

def work(p, person, minutes, cancel=False):
    p.model.person, p.model.minutes, p.model.duty = person, minutes, True
    p.model.words = person + ", помоги для Эрна сверить местные грузовые записи."
    p.say(p.model.words)
    quote = p.view["activity"]
    assert quote["kind"] == "WORK" and quote["person"] == person and quote["minutes"] == minutes
    if cancel:
        p.step("CANCEL")
        return
    cmd = p.lost_response("CONFIRM", hire=p.hires[p.view["seat"], person]["key"], recipient="resident:opening", minutes=minutes)
    p.entries.append((p.view["seat"], cmd["expected"] + 1, dict(kind="WORK", number=p.hires[p.view["seat"], person]["number"],
                     person=person, work=quote["work"], place="Площадь", minute=p.view["minute"],
                     beneficiary="Эрн", minutes=minutes)))

def expected(p, page):
    records, now = [], p.view["minute"]
    for seat, revision, saved in p.entries:
        if seat != p.view["seat"]:
            continue
        item = dict(saved)
        left = max(0, item["minute"] + item.get("minutes", 1440) - now)
        item["remainingMinutes"] = left
        if item["kind"] == "WORK":
            item["status"] = "RUNNING" if left else "DONE"
        key = (0, now + left, revision) if item.get("status") == "RUNNING" else (1, -revision, 0)
        records.append((key, item))
    rows = [item for _, item in sorted(records, key=lambda pair: pair[0])]
    return dict(page=page, pages=(len(rows) + 5) // 6, total=len(rows),
                running=sum(row.get("status") == "RUNNING" for row in rows), entries=rows[(page - 1) * 6:page * 6])

def active_request(p, page=1):
    return dict(gameId=p.response["gameId"], seat=p.view["seat"], expected=p.view["revision"], activePage=page)

def current(p):
    rows = []
    for seat, _, entry in p.entries:
        if entry["kind"] != "HIRE" or seat != p.view["seat"]:
            continue
        left = entry["minute"] + 1440 - p.view["minute"]
        if left > 0:
            rows.append(dict(entry, remainingMinutes=left))
    count = (len(rows) + 5) // 6
    for page in range(1, count + 1):
        section = dict(page=page, pages=count, total=len(rows), entries=rows[(page-1)*6:page*6])
        if page == 1:
            assert p.view["activeLog"] == section
        reply = p.read_only(active_request(p, page))
        assert reply == dict(p.response, view=dict(p.view, activeLog=section)), "Wrong active contracts"
    p.read_only(active_request(p, count + 1), 400)

def pages(p):
    current(p)
    assert "serviceLog" in p.view, "ADR-0064 missing serviceLog for accepted personal contracts"
    assert p.view["serviceLog"] == expected(p, 1), (p.view["serviceLog"], expected(p, 1))
    for page in range(1, expected(p, 1)["pages"] + 1):
        reply = p.read_only(p.page(page))
        assert reply == dict(p.response, view=dict(p.view, serviceLog=expected(p, page))), "Wrong private page"
    assert p.read_only({}) == p.response, "Page selection became persistent"
    assert p.read_only(dict(gameId=p.response["gameId"])) == p.response

def negatives(p):
    active = active_request(p)
    for invalid in (dict(active, activePage=True), dict(active, activePage=0), dict(active, servicePage=1),
                    dict(active, factPage=1), dict(active, operation="f" * 32)):
        p.read_only(invalid, 400)
    p.read_only(dict(active, seat="p2"), 409)
    p.read_only(dict(active, expected=active["expected"] - 1), 409)
    good = p.page(2)
    for key in good:
        p.read_only({k: v for k, v in good.items() if k != key}, 400)
    for value in (0, -1, 3, "2", True, None, 1.0, {}, []):
        p.read_only(dict(good, servicePage=value), 400)
    for key, value in (("operation", "f" * 32), ("verb", "CONTINUE"), ("input", {}), ("extra", True)):
        p.read_only(dict(good, **{key: value}), 400)
    for value in (True, "1", None, 1.0):
        p.read_only(dict(good, expected=value), 400)
    p.read_only(dict(good, seat="p2"), 409)
    p.read_only(dict(good, expected=good["expected"] - 1), 409)
    p.read_only(dict(good, gameId="f" * 32), 409)
    p.read_only(dict(good, gameId="other-game"), 400)
    p.read_only(dict(good, seat=None), 400)

def setup(p):
    heroes = [dict(seat=s, character=n, basis=b, skin=None) for s, n, b in
              (("p1", "Ари", "BARD"), ("p2", "Бран", "WIZARD"))]
    p.step("CREATE", starter="p1", heroes=heroes, premise=tides.PREMISE)
    assert p.view["phase"] == "DRAFT" and "serviceLog" not in p.view
    p.step("ACCEPT")
    for seat, spell, skills in (("p1", tides.WORD, ["PERCEPTION", "PERSUASION", "INSIGHT"]),
                                ("p2", tides.BOLT, ["ARCANA", "HISTORY"])):
        p.uncover(seat)
        p.step("SHEET", **tides.SHEET, classSkills=skills, spells=[spell], backgroundGold=True)
        assert "activeLog" not in p.view and "serviceLog" not in p.view
    p.uncover("p1")
    hire(p, NAMES[5], cancel=True)
    for person, rate in zip(NAMES[:4], ("SKILLED", "UNTRAINED", "FAVOR", "SKILLED")):
        hire(p, person, rate)
    work(p, NAMES[0], 10, cancel=True)
    work(p, NAMES[0], 10)
    p.model.words = ""
    p.say("Устраиваю короткий отдых.")
    p.step("CONFIRM")
    p.step("REST_FINISH")
    p.uncover("p2")
    assert "activeLog" not in p.view and "serviceLog" not in p.view, "Another hero's history or counters leaked"
    hire(p, NAMES[4])
    work(p, NAMES[4], 60)
    p.uncover("p1")
    for person, minutes in zip(NAMES[:3], (60, 30, 30)):
        work(p, person, minutes)
    print("Prepared two heroes, 5 hires, 5 work orders, 1 completed and 4 running", flush=True)

def verify(p, root):
    pages(p)
    assert expected(p, 1)["total"] == 8 and expected(p, 1)["running"] == 3
    negatives(p)
    old = p.page(2)
    sessions = {row[1] for row in tides.stored(p.folder)[0]}
    cmd = p.step("CONTINUE")
    p.resume(cmd)
    assert len({row[1] for row in tides.stored(p.folder)[0]}) == len(sessions) + 1
    p.read_only(old, 409)
    pages(p)
    p.step("PASS", next="p2")
    assert p.view == dict(phase="HANDOFF", seat="p2", revision=p.view["revision"])
    p.read_only(p.page(), 409)
    p.read_only(active_request(p), 409)
    p.uncover()
    pages(p)
    assert expected(p, 1)["total"] == 2 and expected(p, 1)["running"] == 1
    p.read_only(p.page(2), 400)
    p.read_only(dict(p.page(), seat="p1"), 409)
    p.uncover("p1")
    pages(p)
    other = History(p.home, root / "other-game", p.env, p.model)
    other.metrics = []
    other.step("CREATE", starter="p1", heroes=[dict(seat="p1", character="Ари", basis="BARD", skin=None)], premise=tides.PREMISE)
    assert other.response["gameId"] != p.response["gameId"] and "serviceLog" not in other.view
    p.read_only(dict(p.page(), gameId=other.response["gameId"]), 409)
    other.reads = p.reads
    other.read_only(dict(gameId=other.response["gameId"], seat="p1", expected=other.view["revision"], servicePage=1), 409)
    # A private introduction for p1 must not suppress a namesake offered to p2.
    cash = p.view["purseCp"]
    p.uncover("p2")
    before = p.view["purseCp"]
    count = len(p.model.calls)
    hire(p, NAMES[0], "UNTRAINED")
    assert p.model.calls[count:] == ["ACTIVITY", "ARCHITECT"]
    assert p.contacts["p1", NAMES[0]] != p.contacts["p2", NAMES[0]]
    assert p.view["purseCp"] == before - 20
    p.model.words = ""
    count = len(p.model.calls)
    question = p.say(tides.HIRE_QUESTION, "QUESTION")
    assert p.model.calls[count:] == ["ACCOUNT_REVIEW", "GM"], "Private hire question source sequence"
    reply = p.view["answer"]["reply"]
    assert NAMES[0] in reply and NAMES[4] in reply and all(name not in reply for name in NAMES[1:4])
    p.resume(question)
    pages(p)
    p.uncover("p1")
    assert p.view["purseCp"] == cash
    count = len(p.model.calls)
    p.say(tides.HIRE_QUESTION, "QUESTION")
    assert p.model.calls[count:] == ["ACCOUNT_REVIEW", "GM"], "Active hire question source sequence"
    reply = p.view["answer"]["reply"]
    assert all(name in reply for name in NAMES[:4]) and NAMES[4] not in reply
    pages(p)
    print("PASS: distinct private namesakes, unchanged peer balance, active roster after restart", flush=True)

def copy_play_database(folder, target):
    """Close both handles before CONTINUE so its WAL checkpoint cannot spill into a later read."""
    target.mkdir(mode=0o700)
    before = fingerprint(folder)
    with closing(tides.shared["database"](folder)) as source, closing(sqlite3.connect(target / "campaign.sqlite")) as dest:
        source.backup(dest)
    assert tides.stored(target) == tides.stored(folder) and fingerprint(folder) == before


def play_copy(p, root, name="play-save"):
    assert p.view["phase"] == "PLAY" and expected(p, 1)["total"] >= 7
    copy_play_database(p.folder, root / name)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700)
    (root / "tmp").mkdir(mode=0o700)
    model = HTTPServer(("127.0.0.1", 0), Provider)
    model.calls, model.failures, model.words = [], [], ""
    threading.Thread(target=model.serve_forever, daemon=True).start()
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
    env.update(AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-service-history",
               AETHERION_STORY_METRICS="1", AETHERION_RECALL="0", HOME=str(root),
               JAVA_OPTS=f'-Djava.io.tmpdir="{root / "tmp"}" -Duser.home="{root}"')
    p = History(home, root / "save", env, model)
    p.metrics, p.reads, p.entries, p.hires, p.contacts = [], [], [], {}, {}
    report = dict(provider="SCRIPTED", scope="SERVER_CLI", status="FAILED", distribution=str(home),
                  jars={f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted((home / "lib").glob("*.jar"))})
    try:
        setup(p)
        play_copy(p, root)
        report["httpPlaySave"] = "play-save"
        verify(p, root)
        for provider in ("Орса", "Ладая", "Рема"):
            hire(p, provider, "FAVOR")
        assert p.view["activeLog"]["total"] == 7
        pages(p)
        play_copy(p, root, "roster-save")
        print("PASS: seven current agreements, separate pages without model or storage writes", flush=True)
        assert not model.failures
        report["status"] = "PASS"
        print("PASS: personal pages, order, counters, handoff, invalid/stale/game isolation and continuation", flush=True)
    except Exception as error:
        report["failure"] = type(error).__name__ + ": " + str(error)
        raise
    finally:
        model.shutdown()
        model.server_close()
        report.update(roles=model.calls, providerFailures=model.failures, reads=p.reads, metrics=p.metrics,
                      accepted=p.entries, databaseSha256=fingerprint(p.folder), lastResponse=p.response)
        (root / "service-history.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
