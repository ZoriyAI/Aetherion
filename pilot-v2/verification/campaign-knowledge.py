#!/usr/bin/env python3
"""ADR-0070 offline packaged-CLI A/B proof; synthetic provider, no human acceptance.
Usage: python3 -B verification/campaign-knowledge.py DIST NEW_OUTPUT_DIRECTORY
Retains all four synthetic saves, identical game inputs, full model requests and
receipts. Existing output is refused. No hosted provider or Gradle is launched.
"""
import importlib.util
import json
import os
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("knowledge_reference", Path(__file__).with_name("campaign-reference.py"))
reference = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reference)
history, tides = reference.history, reference.tides
PREMISE = ("Лес Forest окружает порт: лес, берег и алхимия определяют жизнь поселения. "
           "Мастера чинят инструменты, а алхимик исследует исчезновение медных колоколов.")
QUESTIONS = ("Как работает Кинжал?", "Как работает Истощение?", "Как работает состояние Stunned?",
             "Как работает длительный отдых по SRD 5.2.1?")
PROFILES = (("off", False, False), ("gm", True, False), ("architect", False, True), ("both", True, True))


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def validate(model, role, context):
    enabled = model.architect if role == "ARCHITECT" else model.gm
    rules = context.get("rulesReference")
    if enabled:
        assert isinstance(rules, dict), role + " missing rulesReference"
        assert rules.get("edition") == "SRD-5.2.1", "Wrong rules edition"
        cards = rules.get("cards")
        assert isinstance(cards, list) and cards, "Missing reviewed rules cards"
        assert len({c["id"] for c in cards}) == len(cards), "Duplicate rules card"
        for card in cards:
            assert set(card) == {"id", "section", "rule"}, "Unexpected rules card fields"
            assert all(isinstance(v, str) and v.strip() for v in card.values())
        if role == "GM":
            expected = dict(zip(QUESTIONS[1:], ("EXHAUSTION", "STUNNED", "REST_LONG"))).get(
                context.get("current", {}).get("words"))
            if expected:
                assert expected in {c["id"] for c in cards}, "Missing topic rule: " + expected
    else:
        assert rules is None, "Disabled role received rulesReference"
    if role == "ARCHITECT":
        if model.architect:
            entries = context.get("settingReferences", {}).get("entries")
            assert isinstance(entries, list) and entries, "Missing typed setting examples"
            assert all(isinstance(e, dict) and e.get("id") for e in entries)
        else:
            assert "settingReferences" not in context, "Disabled architect received setting examples"
    if role == "GM" and context.get("current", {}).get("words") == QUESTIONS[0]:
        if model.gm:
            cards = context.get("gmReferences", {}).get("cards", [])
            assert {c["id"] for c in cards} == {"weapon:dagger"}, "Missing/private/foreign dagger reference"
        else:
            assert "gmReferences" not in context, "Disabled GM received personal references"


def answer(role, context, schema=None):
    if role == "ACCOUNT_REVIEW":
        assert context.get("current") in QUESTIONS, "UNEXPECTED_WITNESS_QUESTION"
        return tides.witness_source(context, schema, context["current"])
    if role == "ARCHITECT":
        return dict(personRole='Смотрительница приливных отметок', secondRole="", thirdRole="",
                    place="Медная пристань", person="Нела", need="Сверить отметки прилива",
                    opening="У медного колокола Нела осматривает пустую мерную рейку.",
                    central="Расспросить о рейке", side="Осмотреть колокол", secondPerson="", secondNeed="",
                    thirdPerson="", thirdNeed="", pastWitness="OPENING", pastHours="2", pastAccount="Я видела пустую рейку.")
    if role == "ACTIVITY":
        return dict(kind="SHORT" if "отдых" in context["current"].lower() else "NONE", reply="")
    if role == "CHECK":
        return dict(skill="PERCEPTION", ability="WIS", dc="13", onSuccess="Виден смоляной след.", onFailure="Верёвка мокрая.")
    assert role == "GM", "Unexpected role: " + role
    if context["current"]["kind"] == "QUESTION":
        assert "newsTopics" not in context, "NEWS_TOPICS_AFTER_OTHER"
        if "articleKeys" in context:
            assert set(context) <= {"current", "rulesReference", "gmReferences", "articleKeys"}
            return dict(kind="ANSWER", reply=context["articleKeys"][0], development="")
        return dict(kind="ANSWER", reply="Синтетический ответ для проверки доставки справки.", development="")
    return dict(kind="RULE", reply="Что различимо на верёвке?", development="")


class Provider(history.Provider):
    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        role = schema["name"]
        self.server.calls.append(role)
        number = len(self.server.calls)
        # Preserve the exact OpenAI-compatible request before any assertion, including RED runs.
        write_json(self.server.root / "model-requests" / f"{number:03d}-{role}.json", request)
        with (self.server.root / "model-requests.jsonl").open("a", encoding="utf-8") as out:
            out.write(json.dumps(dict(index=number, role=role, request=request), ensure_ascii=False) + "\n")
        try:
            assert self.client_address[0] == "127.0.0.1"
            context = json.loads(request["messages"][1]["content"])
            try:
                if role != "ACCOUNT_REVIEW":
                    validate(self.server, role, context)
            except Exception as error:
                # Continue producing all four comparable corpora even when an older package is RED.
                self.server.failures.append(dict(index=number, role=role, failure=type(error).__name__ + ": " + str(error)))
            result = answer(role, context, schema)
            result = {key: result[key] for key in schema["schema"]["properties"]}
            for key, value in result.items():
                field = schema["schema"]["properties"][key]
                assert "enum" not in field or value in field["enum"], (role, key, value)
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(result)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(dict(index=number, role=role, failure=type(error).__name__ + ": " + str(error)))
            body = b"Scripted knowledge provider failed"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Knowledge(reference.Reference):
    def __init__(self, *args):
        super().__init__(*args)
        self.trace = []

    def step(self, verb, **inputs):
        command = super().step(verb, **inputs)
        self.trace.append(dict(verb=verb, input=inputs, view=self.view))
        return command


def scenario(p):
    calls = p.model.calls
    p.step("CREATE", starter="p1", heroes=[dict(seat="p1", character="Ива", basis="BARD", skin=None)], premise=PREMISE)
    assert calls == ["ARCHITECT"]
    p.step("ACCEPT")
    p.step("SHEET", **tides.SHEET, classSkills=["PERCEPTION", "PERSUASION", "INSIGHT"], spells=[tides.WORD],
           preparedCureWounds=True, weapon="weapon:dagger", weaponAbility="DEX")
    assert p.view["equippedWeapon"]["id"] == "weapon:dagger"
    for question in QUESTIONS:
        before = len(calls)
        command = p.say(question, "QUESTION")
        direct = p.model.gm and question == QUESTIONS[1]
        expected = [] if direct else ["ACCOUNT_REVIEW", "GM"]
        assert calls[before:] == expected, "Question source/GM dispatch sequence"
        if direct:
            assert p.view["ruleAnswer"]["RU"] == p.view["answer"]["reply"]
            assert "Exhaustion" in p.view["ruleAnswer"]["EN"]
        assert p.view["answer"]["kind"] == "ANSWER"
        if p.model.gm:
            fact = ("1к4", "5 футов", "скорость", "8 часов")[QUESTIONS.index(question)]
            assert fact in p.view["answer"]["reply"], p.view["answer"]
        p.resume(command)
    before = len(calls)
    command = p.say("Устраиваю короткий отдых.")
    assert calls[before:] == ["ACTIVITY"], "Rest proposal added a model request"
    p.resume(command)
    p.step("CANCEL")
    before = len(calls)
    command = p.say("Сравниваю следы верёвки с узлом на перилах, не трогая вещи.")
    assert calls[before:] == ["ACTIVITY", "GM", "CHECK"], "Check planning repeated or skipped a role"
    assert tides.stored(p.folder)[1]["base"]["plan"]["dc"] == 13
    p.resume(command)
    p.read_only({})
    assert len(p.metrics) == len(calls), "Metrics/model dispatch count differs"
    assert len(calls) == (11 if p.model.gm else 13), "Unexpected role dispatch count"


def mechanical_trace(trace):
    # Answers intentionally differ; permit only the text of the four rule explanations to change.
    copy = json.loads(json.dumps(trace))
    for step in copy:
        answer = step["view"].get("answer")
        if answer and answer["kind"] == "ANSWER" and step["input"].get("line", {}).get("words") in QUESTIONS:
            localized = step["view"].pop("ruleAnswer", None)
            if localized is not None:
                assert set(localized) == {"RU", "EN"} and answer["reply"] == localized["RU"]
            answer["reply"] = "<checked separately>"
    return copy


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700)
    report = dict(provider="SCRIPTED_LOCALHOST", scope="SERVER_CLI", status="FAILED", distribution=str(home),
                  profiles={}, checks=[], jars={p.name: reference.digest(p) for p in sorted((home / "lib").glob("*.jar"))},
                  catalogSha256=reference.catalog(home), modelCorpus="<profile>/model-requests/NNN-ROLE.json")
    baseline = None
    try:
        for name, gm, architect in PROFILES:
            folder = root / name
            folder.mkdir(mode=0o700)
            (folder / "tmp").mkdir(mode=0o700)
            (folder / "model-requests").mkdir(mode=0o700)
            config = dict(schemaVersion=1, gm=gm, architect=architect, operatorMcp=False, dnd5eApi=False, open5e=False)
            write_json(folder / "profile.json", config)
            env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
            env.pop("AETHERION_JEV_CONFIG", None)
            env.update(HOME=str(folder), JAVA_OPTS=f'-Djava.io.tmpdir="{folder / "tmp"}" -Duser.home="{folder}"',
                       AETHERION_KNOWLEDGE_CONFIG=str(folder / "profile.json"), AETHERION_AI_MODEL="scripted-knowledge",
                       AETHERION_STORY_METRICS="1", AETHERION_RECALL="0")
            model = HTTPServer(("127.0.0.1", 0), Provider)
            model.calls, model.failures, model.root, model.gm, model.architect = [], [], folder, gm, architect
            threading.Thread(target=model.serve_forever, daemon=True).start()
            env["AETHERION_AI_PORT"] = str(model.server_port)
            p = Knowledge(home, folder / "save", env, model)
            p.metrics, p.reads = [], []
            result = dict(config=config, status="FAILED")
            report["profiles"][name] = result
            try:
                scenario(p)
                if baseline is None:
                    baseline = mechanical_trace(p.trace)
                result["gameplayEquivalent"] = mechanical_trace(p.trace) == baseline
                assert result["gameplayEquivalent"], "Knowledge profile changed gameplay projection or input"
                assert not model.failures, "Knowledge delivery contract failed; see providerFailures"
                result["status"] = "PASS"
            except Exception as error:
                result["failure"] = type(error).__name__ + ": " + str(error)
            finally:
                model.shutdown()
                model.server_close()
                result.update(roles=model.calls, dispatchCount=len(model.calls), providerFailures=model.failures, metrics=p.metrics, reads=p.reads,
                              databaseSha256=history.fingerprint(p.folder), lastResponse=p.response)
                write_json(folder / "gameplay.json", p.trace)
                write_json(root / "knowledge.json", report)
            print(name, result["status"], len(model.calls), "dispatches", flush=True)
        assert reference.catalog(home) == report["catalogSha256"], "Catalog changed"
        assert all(p["status"] == "PASS" for p in report["profiles"].values()), "One or more profiles failed"
        report["checks"] = ["four identical mechanical traces, with separately checked rule answers", "exact role-separated user-context delivery",
                            "dagger owner reference and exhaustion rule", "Stunned and long-rest questions delivered",
                            "ACTIVITY/CHECK coverage", "11 dispatches with GM knowledge, otherwise 13; restart and receipt replay add none",
                            "unchanged packaged catalogs; isolated retained synthetic saves"]
        report["status"] = "PASS"
    finally:
        write_json(root / "knowledge.json", report)
    print("PASS: offline four-profile packaged campaign knowledge A/B; no human/model quality acceptance")


if __name__ == "__main__":
    main()
