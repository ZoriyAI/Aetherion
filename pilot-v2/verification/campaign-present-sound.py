#!/usr/bin/env python3
"""python3 -B verification/campaign-present-sound.py DIST NEW_OUTPUT [--live]

Two independent packaged-server questions after a SCRIPTED two-player seed.
--live uses the configured AETHERION_AI_PORT/MODEL/KEY_FILE for two questions.
AETHERION_PRESENT_CURRENT_QUESTION / AETHERION_PRESENT_PAST_QUESTION optionally
override the same reproducible synthetic questions used by the scripted check.
Literal saved answers and real STORY_METRICS counts/replay are checked in both modes.
No private logs; saves retained. Scripted proof is not live, browser, phone or human acceptance.
"""
import argparse
import copy
import hashlib
import json
import os
import re
import runpy
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

bots = runpy.run_path(str(Path(__file__).with_name("campaign-table-bots.py")))
Table, stored, database = bots["Table"], bots["stored"], bots["shared"]["database"]
copy_database = runpy.run_path(str(Path(__file__).with_name("campaign-dialogue-branches.py")))["copy_database"]
OPENING = "Над стойкой непрерывно вращается барабан: его полотняная лента ритмично шуршит."
PAST = "Перед рассветом над крышей раздался один низкий гул. Затем стало тихо."
TERMS = "По знаку «Латунная пауза» встречаемся у синего шкафа после двух коротких свистков. Сигнал ещё не подавали."
QUESTIONS = {"current": "Таиса, что сейчас шуршит над стойкой?",
             "past": "Таиса, что вы лично слышали здесь двенадцать часов назад?"}
METRIC = re.compile(r"STORY_METRICS role=([A-Z_]+) calls=(\d+) transportRetries=(\d+) ms=(\d+) completed=(true|false) input=(null|\d+) output=(null|\d+)")
DETAILS = ("эмблему на конверте", "переплёт справочника", "форму пресс-папье", "узор на подносе",
           "деления линейки", "кромку стеклянной чаши", "рисунок почтовой марки", "размеры пустого ящика",
           "оттиск старого штемпеля", "цвет сушильной бумаги")


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def snapshot(folder):
    with database(folder) as db:
        return hashlib.sha256("\n".join(db.iterdump()).encode()).hexdigest()


def failure_code(error):
    value = error.args[0] if error.args and isinstance(error.args[0], str) else ""
    return value if re.fullmatch(r"[A-Z_]+", value) else type(error).__name__


def metrics(folder):
    lines = [line for path in sorted(folder.glob("jvm-stream-*.stderr")) for line in path.read_text().splitlines() if line.startswith("STORY_METRICS ")]
    matches = [METRIC.fullmatch(line) for line in lines]
    assert all(matches), "METRIC_FORMAT"
    return [match.groups() for match in matches]


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            schema = request["response_format"]["json_schema"]
            role, context = schema["name"], json.loads(request["messages"][1]["content"])
            self.server.calls.append(role)
            answer = self.seed(role, context) if self.server.stage == "seed" else self.question(role, context, schema)
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert set(answer) == set(schema["schema"]["required"]), "SCHEMA_FIELDS"
            assert all("enum" not in props[k] or v in props[k]["enum"] for k, v in answer.items()), "SCHEMA_ENUM"
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(failure_code(error))
            self.send_response(500)
            body = b"SCRIPTED present-sound contract failure"
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def seed(self, role, context):
        if role == "ARCHITECT":
            return dict(personRole='Почтовая служащая', secondRole="", thirdRole="",
                        place="Станция аэростатной почты Охра", person="Таиса", need="Разобрать входящую почту",
                        opening=OPENING, central="Осмотреть почтовые приборы", side="Поговорить о доставке",
                        secondPerson="", secondNeed="", thirdPerson="", thirdNeed="",
                        pastWitness="OPENING", pastHours="12", pastAccount=PAST)
        if role == "ACTIVITY":
            return dict(kind="NONE", reply="")
        if role == "ACCOUNT_REVIEW":
            if context.get("scopeOnly"):
                return dict(scope="PLAY")
            if context.get("speechQuestion"):
                return dict(topic="OTHER")
            return dict({str(row["position"]): "OTHER" for row in context["accounts"]}, purpose="NEW")
        assert role == "GM", "SEED_ROLE"
        return self.server.answer

    def question(self, role, context, schema):
        assert role == "ACCOUNT_REVIEW", "QUESTION_ROLE"
        stage = {("PAST", "PRESENT", "OTHER"): "SOURCE", ("PAST", "OTHER"): "CONFIRM", ("UNKNOWN", "OPENING"): "DETAIL"}.get(tuple(schema["schema"]["properties"]["source"]["enum"]))
        assert stage == ("SOURCE" if len(self.server.calls) == 1 else "DETAIL" if self.server.stage == "current" else "CONFIRM"), "SOURCE_STAGE_SCHEMA"
        assert self.server.calls == ["ACCOUNT_REVIEW"] * (1 if stage == "SOURCE" else 2), "BOUNDED_REVIEW"
        assert all(text not in json.dumps(context, ensure_ascii=False) for text in (PAST, TERMS)), "PRIVATE_OR_UNRELATED_CONTEXT"
        assert context == (dict(opening=OPENING, current=self.server.words) if stage == "DETAIL" else dict(current=self.server.words)), "SOURCE_DETAIL_CONFIRM_EXACT_INPUT"
        if stage == "SOURCE":
            return dict(source="PRESENT" if self.server.stage == "current" else "PAST")
        self.server.reviews += 1
        return dict(source="OPENING" if self.server.stage == "current" else "PAST")


def seed(home, folder, env, model, timeout):
    folder.mkdir(mode=0o700)
    p = Table(home, folder, env, model, stream_timeout_seconds=timeout)
    p.handoffs = 0
    try:
        p.step("CREATE", starter="p1", heroes=[dict(seat=s, character=n, basis="FIGHTER", skin=None)
               for s, n in (("p1", "Рем"), ("p2", "Ойра"))], premise="Станция аэростатной почты Охра; свободное исследование без обязательного задания.")
        p.step("ACCEPT")
        for seat in ("p1", "p2"):
            p.seat(seat)
            p.step("SHEET", **bots["SHEET"])
        p.seat("p1")
        scenes = [("Осматриваю входную витрину.", "В витрине лежат цветные конверты."),
                  ("Предлагаю условиться о знаке «Латунная пауза».", TERMS)]
        scenes += [("Рассматриваю " + detail + ".", "Доступна для осмотра деталь: " + detail + ".") for detail in DETAILS]
        for words, fact in scenes:
            model.answer = dict(kind="SCENE", reply=fact, development=fact)
            p.say(words)
        p.seat("p2")
        p.step("CONTINUE")
        p.restart()
        p.resume()
        state = stored(folder)[1]
        assert state["base"]["story"]["world"]["opening"] == OPENING, "SEED_OPENING"
        assert state["base"]["story"]["history"][1]["gm"]["development"] == TERMS, "SEED_AGREEMENT"
        assert all(TERMS not in str(row) and OPENING not in str(row) for row in p.view["recent"]), "SEED_RECENT"
        assert state["minute"] == 0 and not state["placeHistory"]["hearings"], "SEED_CLOCK_HEARINGS"
        with database(folder) as db:
            reports = db.execute("SELECT witness_key,source,minute,account FROM campaign_place_report_trail").fetchall()
        assert reports == [("resident:opening", "BEFORE", -720, PAST)], "SEED_WITNESS_TIME"
        assert not model.failures, "SEED_PROVIDER"
        return copy.deepcopy(p.response)
    finally:
        p.restart()


def check_answer(view, command, kind, before_rows, before, rows, after):
    answer = view["answer"]
    assert answer["kind"] == "ANSWER" and answer["development"] == "", "QUESTION_ANSWER_SHAPE"
    if kind == "current":
        assert answer["reply"] == OPENING, "CURRENT_SOUND_LITERAL"
        assert after["placeHistory"] == before["placeHistory"], "CURRENT_HEARING_WRITE"
    else:
        assert answer["reply"] == "Таиса — «" + PAST + "»", "PAST_WITNESS_LITERAL"
        hearings = after["placeHistory"]["hearings"]
        assert hearings[:-1] == before["placeHistory"]["hearings"] and len(hearings) == len(before["placeHistory"]["hearings"]) + 1, "PAST_HEARING_COUNT"
        assert hearings[-1] == dict(operation=command["operation"], revision=command["expected"] + 1,
                                   witness="OPENING", place="place:opening", reports=["report:" + before_rows[1][3]]), "PAST_HEARING_IDENTITY"
    assert after["base"]["story"] == before["base"]["story"], "QUESTION_PUBLIC_WRITE"
    for key in ("minute", "actors", "residents", "party", "journey"):
        assert after.get(key) == before.get(key), "QUESTION_SPENT_STATE"
    assert rows[:-1] == before_rows and rows[-1][3:6] == (command["operation"], "p2", "SPEAK"), "QUESTION_SINGLE_RECEIPT"


def branch(home, folder, source, response, env, model, kind, words, live, timeout):
    folder.mkdir(mode=0o700)
    copy_database(source / "campaign.sqlite", folder / "campaign.sqlite")
    p = Table(home, folder, env, model, stream_timeout_seconds=timeout)
    p.response, p.handoffs = copy.deepcopy(response), 0
    model.stage, model.words, model.calls, model.reviews = kind, words, [], 0
    try:
        p.resume()
        before_rows, before = stored(folder)
        command = p.say(words, "QUESTION")
        rows, after = stored(folder)
        if not live:
            assert model.calls == ["ACCOUNT_REVIEW", "ACCOUNT_REVIEW"] and model.reviews == 1 and not model.failures, "EXACT_TYPED_REVIEW_REQUIRED"
        check_answer(p.view, command, kind, before_rows, before, rows, after)
        digest, calls = snapshot(folder), list(model.calls)
        p.restart()
        samples = metrics(folder)
        assert [row[0] for row in samples] == ["ACCOUNT_REVIEW", "ACCOUNT_REVIEW"], "METRIC_ROLES"
        assert sum(int(row[1]) for row in samples) == 2 and all(row[4] == "true" for row in samples), "METRIC_COMPLETION_COUNT"
        p.resume(command)
        p.restart()
        assert snapshot(folder) == digest and model.calls == calls, "RESTART_REPLAY_WRITE_OR_MODEL"
        assert metrics(folder) == samples, "REPLAY_MODEL_METRICS_CHANGED"
        return dict(case=kind, status="PASS", seed="SCRIPTED", questionProvider="LIVE" if live else "SCRIPTED",
                    modelCalls=sum(int(row[1]) for row in samples), modelRoles=[row[0] for row in samples], transportRetries=sum(int(row[2]) for row in samples), replayMetricDelta=0,
                    hearingsAdded=len(after["placeHistory"]["hearings"]) - len(before["placeHistory"]["hearings"]), replayUnchanged=True, snapshotSha256=digest)
    finally:
        p.restart()


def configuration():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--timeout-seconds", type=float, default=900)
    args = parser.parse_args()
    assert __debug__, "ASSERTIONS_REQUIRED"
    home, root = args.dist.resolve(), args.output.resolve()
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file(), "DISTRIBUTION_REQUIRED"
    questions = {kind: os.environ.get("AETHERION_PRESENT_" + kind.upper() + "_QUESTION", default)
                 if args.live else default for kind, default in QUESTIONS.items()}
    live = {key: os.environ[key] for key in ("AETHERION_AI_PORT", "AETHERION_AI_MODEL", "AETHERION_AI_KEY_FILE") if key in os.environ}
    if args.live:
        assert live.get("AETHERION_AI_PORT") and live.get("AETHERION_AI_MODEL"), "EXPLICIT_LIVE_PROVIDER_REQUIRED"
    root.mkdir(mode=0o700, exist_ok=False)
    return args, home, root, questions, live


def main():
    args, home, root, questions, live = configuration()
    report = dict(status="RUNNING", cases=[], live=args.live, limitation="Scripted seed; no browser, physical phone or human acceptance",
                  scriptSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.stage, model.calls, model.failures = "seed", [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME") if key in os.environ}
        env.update(LANG="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_RECALL="0", AETHERION_STORY_METRICS="1",
                   AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-present-sound")
        try:
            source = root / "seed"
            report["phase"] = "seed"
            response = seed(home, source, env, model, args.timeout_seconds)
            seed_hash = snapshot(source)
            for kind, question in questions.items():
                report["phase"] = kind
                target_env = dict(env, **live) if args.live else env
                report["cases"].append(branch(home, root / kind, source, response, target_env, model, kind, question, args.live, args.timeout_seconds))
                assert snapshot(source) == seed_hash, "SEED_CHANGED"
                write(root / "proof.json", report)
            report["status"] = "PASS"
        except Exception as error:
            report["status"] = "FAIL"
            report.update(failure=failure_code(error), observedRoles=list(model.calls), providerFailures=list(model.failures))
            raise
        finally:
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(dict(status=report["status"], cases=len(report["cases"]), failure=report.get("failure"))))
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
