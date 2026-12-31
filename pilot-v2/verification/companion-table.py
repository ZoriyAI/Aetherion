#!/usr/bin/env python3
"""Independent scripted companion-context acceptance on a fresh retained table.

JAVA_HOME=... python3 -B companion-table.py DIST NEW_OUTPUT
No real models, existing saves, browser or human acceptance. Both provider and
players are SCRIPTED. A missing incomingCompanion is reported after completing
the reachable game so the baseline fails specifically on that context contract.
"""
import argparse
import copy
from datetime import datetime, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import runpy
import shlex
import sys
import threading

HERE = Path(__file__).resolve().parent
BOTS = runpy.run_path(str(HERE / "campaign-table-bots.py"))
PREMISE = "На острове летающих теплиц двое друзей встречают вечер у стеклянного сада. Они сами выбирают занятия; общих обязательств нет."
REQUEST = "«Мэй, подержишь мой альбом, пока я зарисую цветную тень? Ты можешь отказаться.»"
REFUSAL = "Я не буду держать альбом. Остаюсь у стекла и рассматриваю цветную тень, ничего не перемещая."
CHANGE = "Я передумала: остаюсь рядом и рисую тень на своём листе. За товарища не решаю."
NEXT = "Я сравниваю свой рисунок с узором на стекле, ничего не перемещая."


class ContractFailure(Exception):
    """Only fixed local codes leave this harness; never stringify raw failures."""


def require(value, code):
    if not value:
        raise ContractFailure(code)


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def log(out, level, stage, code):
    row = dict(timestamp=datetime.now(timezone.utc).isoformat(), component="companion-table",
               level=level, stage=stage, code=code)
    with (out / "events.jsonl").open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(row) + "\n")


class SafeServer(HTTPServer):
    def handle_error(self, request, client_address):
        self.failures.append("PROVIDER_TRANSPORT_FAILURE")


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            schema = request["response_format"]["json_schema"]
            context = json.loads(request["messages"][1]["content"])
            role = schema["name"]
            self.server.calls.append(role)
            self.server.contexts.append(dict(role=role, context=context))
            if role == "ARCHITECT":
                answer = dict(personRole="Садовница", secondRole="", thirdRole="", place="Стеклянный сад",
                              person="Тара", need="Разложить рассаду", opening="На стекло падает цветная тень.",
                              central="Осмотреть воздушный причал", side="Узнать о цветной тени",
                              secondPerson="", secondNeed="", thirdPerson="",
                              thirdNeed="", pastWitness="OPENING", pastHours="12", pastAccount="Вечером стекло было сухим.")
            elif role == "ACTIVITY":
                answer = dict(kind="NONE", first="", second="") if context.get("comparisonOnly") else dict(kind="NONE", reply="")
            elif role == "ACCOUNT_REVIEW":
                answer = dict(scope="PLAY", source="OTHER", purpose="NEW")
            elif role == "GM":
                require(context["current"]["kind"] == "FREE", "UNEXPECTED_GM_MOVE")
                answer = dict(kind="SCENE", reply="Тень меняется вместе с вечерним светом.",
                              development="На стекле виден новый оттенок; каждый герой сохраняет собственный выбор.")
            else:
                raise ContractFailure("UNEXPECTED_PROVIDER_ROLE")
            fields = schema["schema"]["properties"]
            answer = {key: answer[key] for key in fields}
            require(set(answer) == set(schema["schema"]["required"]), "PROVIDER_SCHEMA")
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            status = 200
        except Exception:
            self.server.failures.append("SCRIPTED_PROVIDER_FAILURE")
            body, status = b'{"error":"SCRIPTED_PROVIDER_FAILURE"}', 500
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (OSError, ValueError):
            self.server.failures.append("PROVIDER_RESPONSE_FAILURE")


def reopen(p, command=None):
    before, calls = BOTS["stored"](p.folder), list(p.model.calls)
    p.restart()
    p.resume(command)
    require(BOTS["stored"](p.folder) == before and p.model.calls == calls, "RESTART_DUPLICATED_EFFECT")


def play(p, report):
    p.handoffs = 0
    heroes = [dict(seat="p1", character="Лис", basis="FIGHTER", skin=None),
              dict(seat="p2", character="Мэй", basis="FIGHTER", skin=None)]
    p.step("CREATE", starter="p1", heroes=heroes, premise=PREMISE)
    require(p.view["phase"] == "DRAFT", "CREATE_NOT_DRAFT")
    p.step("ACCEPT")
    for hero in heroes:
        p.seat(hero["seat"])
        p.step("SHEET", **BOTS["SHEET"])
    p.seat("p1")
    actors = copy.deepcopy(BOTS["stored"](p.folder)[1]["actors"])
    calls = list(p.model.calls)
    cmd = p.say(REQUEST)
    require(p.model.calls == calls, "QUOTED_REQUEST_CALLED_PROVIDER")
    p.resume(cmd)
    reopen(p, cmd)
    p.step("PASS", next="p2")
    require(p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat="p2"), "CURTAIN_EXPOSED_FIELDS")
    p.reject("SPEAK", line=dict(seat="p2", kind="FREE", thread=None, words=REFUSAL), confirmed=True)
    reopen(p)
    p.step("REVEAL")
    require(p.view.get("addressedBy") == "p1", "RECIPIENT_LOST_ADDRESS")
    recent = p.view.get("recent", [])
    require(any(row["hero"]["seat"] == "p1" and row["hero"]["words"] == REQUEST for row in recent), "RECIPIENT_LOST_ORIGINAL_WORDS")
    require(p.view.get("pending") is None and p.view.get("activity") is None, "MANDATORY_RECIPIENT_DECISION")
    start = len(p.model.contexts)
    cmd = p.say(REFUSAL)
    recipient_calls = copy.deepcopy(p.model.contexts[start:])
    require("addressedBy" not in p.view, "STALE_ADDRESS")
    p.resume(cmd)
    reopen(p, cmd)
    start = len(p.model.contexts)
    cmd = p.say(CHANGE)
    next_calls = copy.deepcopy(p.model.contexts[start:])
    p.resume(cmd)
    p.seat("p1")
    p.say(NEXT)
    reopen(p)
    continued = p.step("CONTINUE")
    reopen(p, continued)
    require(p.view["canFinish"], "FINALE_UNAVAILABLE")
    p.step("FINALE", decision="PROPOSE")
    p.step("FINALE", decision="SIGN", words="Лис запомнит вечерний рисунок.")
    require(p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat="p2"), "FINALE_CURTAIN_EXPOSED_FIELDS")
    p.step("REVEAL")
    p.step("FINALE", decision="DECLINE")
    require(p.view.get("finale") is None, "FINALE_REFUSAL_IGNORED")
    p.say(CHANGE)
    p.step("FINALE", decision="PROPOSE")
    p.step("FINALE", decision="SIGN", words="Мэй запомнит свой выбор.")
    p.step("REVEAL")
    cmd = p.step("FINALE", decision="SIGN", words="Лис завершает вечер добровольно.")
    require(p.view["finale"]["stage"] == "CLOSED", "FINALE_NOT_CLOSED")
    reopen(p, cmd)
    rows, state = BOTS["stored"](p.folder)
    require(state["actors"] == actors, "NARRATION_SPENT_RESOURCES")
    history = state["base"]["story"]["history"]
    for seat, words in (("p1", REQUEST), ("p2", REFUSAL), ("p1", NEXT)):
        require(sum(row["hero"]["seat"] == seat and row["hero"]["words"] == words for row in history) == 1, "ORIGINAL_WORDS_NOT_ONCE")
    require(sum(row["hero"]["seat"] == "p2" and row["hero"]["words"] == CHANGE for row in history) == 2, "FREE_CHANGE_NOT_PRESERVED")
    require([row[2:6] for row in rows] == p.events, "EVENT_TRAIL_MISMATCH")
    require(len({r[1] for r in rows}) == 2, "SECOND_SESSION_MISSING")
    require(not p.model.failures, "PROVIDER_FAILURE")
    expected = dict(speaker="p1", recipient="p2", words=REQUEST, withAction=False)
    issues = []
    for role in ("GM", "ACTIVITY"):
        contexts = [r["context"] for r in recipient_calls if r["role"] == role and not r["context"].get("comparisonOnly")]
        require(len(contexts) == 1, "RECIPIENT_PROVIDER_CALL_COUNT")
        incoming = contexts[0].get("incomingCompanion")
        if incoming is None:
            issues.append(role + "_INCOMING_COMPANION_MISSING")
        else:
            require(incoming == expected, "INCOMING_COMPANION_CONTENT")
        after = [r["context"] for r in next_calls if r["role"] == role]
        require(len(after) == 1 and "incomingCompanion" not in after[0], "STALE_INCOMING_COMPANION")
    scopes = [r["context"] for r in recipient_calls if r["context"].get("comparisonOnly")]
    if not issues:
        require(scopes == [dict(comparisonOnly=True, incomingCompanion=expected, current=REFUSAL)], "SCOPE_NOT_ISOLATED")
    report.update(reachableWorkflow="PASS", events=len(rows), sessions=len({r[1] for r in rows}), finale="CLOSED",
                  originalWords=True, curtainSecrecy=True, duplicateAndRestartStable=True,
                  recipientFreeRefusalAndChange=True, jvmProcesses=p.process_count, contractFailures=issues)
    write(p.folder / "provider-context-evidence.json", p.model.contexts)
    require(not issues, "INCOMING_COMPANION_MISSING")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if not __debug__:
        parser.error("Assertions must be enabled")
    dist, out = args.distribution.resolve(), args.output.resolve()
    require((dist / "bin/server-app").is_file() and (dist / "data/catalog-v2.sqlite").is_file(), "INVALID_DISTRIBUTION")
    require(bool(os.environ.get("JAVA_HOME")), "JAVA_HOME_REQUIRED")
    out.mkdir(mode=0o700)
    tmp = out / "tmp"
    tmp.mkdir(mode=0o700)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", players="SCRIPTED", inferenceRequests=0,
                  scope="PACKAGED_JVM_SQLITE", humanAcceptance=False, browser=False,
                  scriptSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  jars={f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted((dist / "lib").glob("*.jar"))})
    write(out / "proof.json", report)
    p = None
    with SafeServer(("127.0.0.1", 0), Provider) as model:
        model.calls, model.contexts, model.failures = [], [], []
        thread = threading.Thread(target=model.serve_forever, daemon=True)
        thread.start()
        try:
            env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME")}
            env.update(TMPDIR=str(tmp), JAVA_OPTS=shlex.quote("-Djava.io.tmpdir=" + str(tmp)),
                       LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", TABLE_BOTS_NO_RAW_DIAGNOSTICS="1",
                       AETHERION_AI_MODEL="scripted-companion-table", AETHERION_AI_PORT=str(model.server_port),
                       AETHERION_RECALL="0", AETHERION_JEV_ENABLED="0")
            p = BOTS["Table"](dist, out, env, model, stream_timeout_seconds=60)
            log(out, "INFO", "start", "SCRIPTED_TABLE_STARTED")
            play(p, report)
            report["status"] = "PASS"
            log(out, "INFO", "complete", "COMPANION_CONTEXT_VERIFIED")
        except ContractFailure as error:
            report.update(status="FAIL", errorCode=str(error))
            log(out, "ERROR", "verification", str(error))
        except Exception:
            report.update(status="FAIL", errorCode="HARNESS_OPERATION_FAILED")
            log(out, "ERROR", "verification", "HARNESS_OPERATION_FAILED")
        finally:
            try:
                if p is not None:
                    p.restart()
            except Exception:
                report.update(status="FAIL", errorCode="CHILD_CLEANUP_FAILED")
                log(out, "ERROR", "cleanup", "CHILD_CLEANUP_FAILED")
            model.shutdown()
            thread.join(timeout=5)
            report["providerFailures"] = model.failures
            write(out / "proof.json", report)
    print(json.dumps({k: report[k] for k in ("status", "errorCode", "reachableWorkflow", "contractFailures") if k in report}))
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception:
        print('{"status":"FAIL","errorCode":"HARNESS_START_FAILED"}')
        raise SystemExit(1) from None
