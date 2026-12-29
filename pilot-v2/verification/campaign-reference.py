#!/usr/bin/env python3
"""ADR-0068: real packaged --campaign, synthetic local provider, no human acceptance.
Usage: python3 -B verification/campaign-reference.py DIST NEW_OUTPUT_DIR
Retains its own two-hero save and all receipts; refuses an existing output directory.
A missing packaged example uses the source example for regression RED only.
"""
import hashlib
import importlib.util
import json
import os
import re
import sqlite3
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("reference_history", Path(__file__).with_name("campaign-service-history.py"))
history = importlib.util.module_from_spec(spec)
spec.loader.exec_module(history)
tides = history.tides
IDS = {"p1": {"weapon:dagger", tides.WORD, "spell:cure-wounds"}, "p2": {tides.BOLT}}
PREMISE = "На острове медных колоколов два путника ищут причину исчезновения приливных отметок."


class Provider(history.Provider):
    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        self.server.calls.append(schema["name"])
        try:
            assert schema["name"] == "ARCHITECT", "Unexpected model call during reference proof"
            context = json.loads(request["messages"][1]["content"])
            assert "referenceCards" not in json.dumps(context)
            answer = dict(personRole='Смотрительница приливных отметок', secondRole="", thirdRole="",
                          place="Медная пристань", person="Нела", need="Сверить отметки прилива",
                          opening="У медного колокола Нела осматривает пустую мерную рейку.",
                          central="Расспросить о рейке", side="Осмотреть колокол",
                          secondPerson="", secondNeed="", thirdPerson="", thirdNeed="",
                          pastWitness="OPENING", pastHours="2", pastAccount="Я видела рейку без отметок.")
            answer = {key: answer[key] for key in schema["schema"]["properties"]}
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            body = b"Synthetic reference provider failed"
            self.send_response(500)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def catalog(home):
    return {p.name: digest(p) for p in sorted((home / "data").glob("catalog*")) if p.is_file()}


class Reference(history.History):
    def profile(self, path=None):
        self.env.pop("AETHERION_REFERENCE_CONFIG", None)
        if path is not None:
            self.env["AETHERION_REFERENCE_CONFIG"] = str(path)

    def read_only(self, payload, status=200):
        before, metrics = catalog(self.home), list(self.metrics)
        reply = super().read_only(payload, status)
        assert self.metrics == metrics, "Reference read emitted model metrics"
        assert catalog(self.home) == before, "Reference read changed catalog bytes"
        self.reads[-1]["catalogSha256"] = before
        return reply


def bare(reply):
    view = {key: value for key, value in reply["view"].items() if key != "referenceCards"}
    return dict(reply, view=view)


def rendered_translation(language, name, description):
    """The RU card localizes only standalone dice notation. Compare every other character exactly."""
    if language == "ru":
        description = re.sub(r"\b([0-9]*)d([0-9]+)\b", r"\g<1>к\g<2>", description)
    return name, description


def cards(p, reply):
    view = reply["view"]
    rows = view.get("referenceCards")
    assert rows, "ADR-0068 missing referenceCards for equipped/selected/prepared active hero"
    assert type(rows) is list and 1 <= len(rows) <= 4
    assert len({row["id"] for row in rows}) == len(rows), "Duplicate reference identity"
    assert {row["id"] for row in rows} == IDS[view["seat"]], "Foreign or missing reference identity"
    path = p.home / "data/catalog-text-v1.sqlite"
    with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
        for row in rows:
            assert set(row) == {"id", "source", "edition", "usage", "ru", "en"}
            assert (row["source"], row["edition"], row["usage"]) == ("catalog-v2", "srd-2024", "ADVISORY")
            for language in ("ru", "en"):
                text = row[language]
                assert set(text) == {"name", "description"}
                for key, limit in (("name", 120), ("description", 1200)):
                    assert type(text[key]) is str and text[key].strip()
                    assert 1 <= len(text[key].encode("utf-16-le")) // 2 <= limit
                actual = db.execute("SELECT t.display_name,t.description FROM prototype p "
                                    "JOIN prototype_text t ON t.prototype_id=p.id "
                                    "JOIN language l ON l.id=t.language_id "
                                    "WHERE p.revision_id=(SELECT id FROM source_revision) "
                                    "AND p.catalog_key=? AND l.code=?", (row["id"], language.upper())).fetchall()
                assert len(actual) == 1, (row["id"], language, "Missing or ambiguous translation")
                expected = rendered_translation(language, *actual[0])
                assert expected == (text["name"], text["description"]), (row["id"], language, "Text differs from pinned translation")


def setup(p):
    heroes = [dict(seat=s, character=n, basis=b, skin=None) for s, n, b in
              (("p1", "Ива", "BARD"), ("p2", "Орин", "WIZARD"))]
    p.step("CREATE", starter="p1", heroes=heroes, premise=PREMISE)
    p.step("ACCEPT")
    for seat, spell, skills in (("p1", tides.WORD, ["PERCEPTION", "PERSUASION", "INSIGHT"]),
                                ("p2", tides.BOLT, ["ARCANA", "HISTORY"])):
        p.uncover(seat)
        inputs = dict(preparedCureWounds=True, weapon="weapon:dagger", weaponAbility="DEX") if seat == "p1" else {}
        p.step("SHEET", **tides.SHEET, classSkills=skills, spells=[spell], **inputs)
        assert "referenceCards" not in p.view
    p.uncover("p1")
    assert p.view["equippedWeapon"]["id"] == "weapon:dagger"
    assert p.view["selectedSpells"] == [tides.WORD] and p.view["preparedCureWounds"] is True
    assert p.model.calls == ["ARCHITECT"] and not p.model.failures


def profiles(p, root, example):
    baseline = p.read_only({})
    text = example.read_text(encoding="utf-8")
    documents = {"off": '{"enabled":false}', "invalid": '{',
                 "unknown": json.dumps(dict(json.loads(text), extra=True)),
                 "duplicate": text.replace('"enabled": true', '"enabled": true, "enabled": true'),
                 "trailing": text + '{}', "remote": json.dumps(dict(json.loads(text), provider="remote"))}
    paths = {}
    for name, document in documents.items():
        paths[name] = root / (name + ".json")
        paths[name].write_text(document, encoding="utf-8")
        p.profile(paths[name])
        assert p.read_only({}) == baseline, name + " changed the original response"
    p.profile(example)
    enabled = p.read_only({})
    cards(p, enabled)
    assert bare(enabled) == baseline, "Advice changed the original campaign projection"
    assert p.read_only({}) == enabled, "Advice unstable after JVM restart"
    assert p.read_only(dict(gameId=baseline["gameId"])) == enabled
    p.profile()
    assert p.read_only({}) == baseline, "Disabling advice changed the saved game"
    return paths


def handoff(p, example, paths):
    p.profile(paths["invalid"])
    calls = list(p.model.calls)
    cmd = p.step("PASS", next="p2")
    assert p.view == dict(phase="HANDOFF", revision=cmd["expected"] + 1, seat="p2")
    hidden = p.response
    for profile in (None, paths["off"], paths["invalid"], example):
        p.profile(profile)
        assert p.read_only({}) == hidden, "Handoff exposed private advice"
        assert p.read_only(cmd) == hidden, "Replay changed handoff"
    reveal = p.step("REVEAL")
    assert p.view["phase"] == "PLAY" and p.view["seat"] == "p2"
    assert p.view["selectedSpells"] == [tides.BOLT] and not p.view["preparedCureWounds"]
    cards(p, p.response)
    assert p.read_only({}) == p.response and p.read_only(reveal) == p.response
    p.profile()
    assert p.read_only({}) == bare(p.response), "Next seat cannot resume without advice"
    assert p.model.calls == calls, "Reference/handoff/replay called a model"


def run(p, root, example, report):
    setup(p)
    report["checks"].append("synthetic two-hero campaign and real sheets")
    paths = profiles(p, root, example)
    report["checks"].append("default/off/invalid/enabled/restart with unchanged save/catalog bytes")
    handoff(p, example, paths)
    report["checks"].append("private HANDOFF, receipt replay and next active hero only")
    assert p.model.calls == ["ARCHITECT"] and len(p.metrics) == 1 and not p.model.failures
    report["status"] = "PASS"


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700)
    (root / "tmp").mkdir(mode=0o700)
    example = home / "examples/reference-local.json"
    fallback = not example.is_file()
    example = Path(__file__).resolve().parents[1] / "examples/reference-local.json" if fallback else example
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
    env.update(HOME=str(root), JAVA_OPTS=f'-Djava.io.tmpdir="{root / "tmp"}" -Duser.home="{root}"',
               AETHERION_AI_MODEL="scripted-reference", AETHERION_STORY_METRICS="1", AETHERION_RECALL="0")
    model = HTTPServer(("127.0.0.1", 0), Provider)
    model.calls, model.failures = [], []
    threading.Thread(target=model.serve_forever, daemon=True).start()
    env["AETHERION_AI_PORT"] = str(model.server_port)
    p = Reference(home, root / "save", env, model)
    p.metrics, p.reads = [], []
    report = dict(provider="SCRIPTED", scope="SERVER_CLI", status="FAILED", checks=[],
                  distribution=str(home), example=str(example), redOnlySourceTemplate=fallback,
                  jars={f.name: digest(f) for f in sorted((home / "lib").glob("*.jar"))}, catalogSha256=catalog(home))
    try:
        run(p, root, example, report)
        assert not fallback, "Missing packaged example: source-template run cannot establish GREEN"
        print("PASS: optional local reference, exact pinned RU/EN, two seats, no writes or extra model calls")
    except Exception as error:
        report.update(status="FAILED", failure=type(error).__name__ + ": " + str(error))
        raise
    finally:
        model.shutdown()
        model.server_close()
        report.update(roles=model.calls, providerFailures=model.failures, metrics=p.metrics, reads=p.reads,
                      databaseSha256=history.fingerprint(p.folder), lastResponse=p.response)
        (root / "reference.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
