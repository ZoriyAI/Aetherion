#!/usr/bin/env python3
"""Packaged JVM, real local OR-Tools, synthetic localhost storyteller. No access to user campaigns.
Run with DIST, a fresh output folder, and the absolute path to the isolated Python interpreter.
"""
import importlib.util
import json
import os
import sqlite3
import subprocess
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("optimizer_knowledge", Path(__file__).with_name("campaign-knowledge.py"))
knowledge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(knowledge)
tides = knowledge.tides
PREMISE = "Forest desert mountain swamp arctic coastal underwater cave city. Workshop container. Illusion necromancy."
QUESTION = "Как работают Cure Wounds, Healing Word, dagger?"


class Provider(knowledge.history.Provider):
    """Records only observed public keys and uses the same response policy in each isolated run."""

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        role = schema["name"]
        context = json.loads(request["messages"][1]["content"])
        notes = self.server.observed
        self.server.calls.append(role)
        if "knowledgeMenu" in context:
            menu = context["knowledgeMenu"]
            assert menu == schema["schema"]["properties"]["request"]["enum"]
            notes["tools"] = [key for key in menu if key != "SKIP"]
            result = dict(request="SKIP")
        elif role == "ACCOUNT_REVIEW":
            result = tides.witness_source(context, schema, QUESTION)
        else:
            if role == "ARCHITECT":
                entries = context["settingReferences"]["entries"]
                assert len({row["id"] for row in entries}) == len(entries)
                notes["topics"] = [next(row["properties"][key] for key in ("environment", "category", "spell_school")
                                        if key in row["properties"]) for row in entries]
            elif role == "GM":
                cards = context["gmReferences"]
                notes["cards"] = [row["id"] for row in cards["cards"]]
                notes["supplement"] = [row["id"] for row in cards["otherNamed"] if row["description"]]
                assert not cards["additionalTopicsPending"]
            result = knowledge.answer(role, context, schema)
        reply = {k: result[k] for k in schema["schema"]["properties"]}
        data = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(reply)))])).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class PackagedTable(knowledge.Knowledge):
    def call(self, payload, expected=200):
        run = subprocess.run([self.home / "bin/server-app", "--campaign", "data/catalog-v2.sqlite", self.folder],
                             cwd=self.home, env=self.env, input=self.request_bytes(payload), capture_output=True,
                             check=True, timeout=45)
        evidence = [line for line in run.stderr.decode().splitlines()
                    if "component=optimizer " in line or "component=portfolio_solver " in line]
        self.model.observed["diagnostics"].extend(evidence)
        reply = json.loads(run.stdout)
        assert reply["status"] == expected, (payload.get("verb"), reply["status"], self.model.calls)
        return reply


def one(home, folder, interpreter, mode):
    folder.mkdir(mode=0o700)
    (folder / "tmp").mkdir(mode=0o700)
    config = dict(schemaVersion=2, gm=True, architect=True, operatorMcp=False, dnd5eApi=False, open5e=False,
                  gmTools=False, architectTools=True, rulesMcp=False, catalogMcp=True)
    knowledge.write_json(folder / "knowledge.json", config)
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        env.update(HOME=str(folder), JAVA_OPTS=f'-Djava.io.tmpdir="{folder / "tmp"}" -Duser.home="{folder}"',
                   AETHERION_KNOWLEDGE_CONFIG=str(folder / "knowledge.json"), AETHERION_AI_MODEL="scripted",
                   AETHERION_AI_PORT=str(model.server_port), AETHERION_STORY_METRICS="1", AETHERION_RECALL="0",
                   AETHERION_OPTIMIZER="0" if mode == "off" else "1",
                   AETHERION_ORTOOLS_PYTHON=str(interpreter if mode != "missing" else folder / 'absent'))
        model.calls, model.observed = [], {"diagnostics": []}
        thread = threading.Thread(target=model.serve_forever, daemon=True)
        thread.start()
        table = PackagedTable(home, folder / "save", env, model)
        try:
            table.step("CREATE", starter="p1", heroes=[dict(seat="p1", character="Ива", basis="BARD", skin=None)], premise=PREMISE)
            table.step("ACCEPT")
            table.step("SHEET", **tides.SHEET, classSkills=["PERCEPTION", "PERSUASION", "INSIGHT"], spells=[tides.WORD],
                       preparedCureWounds=True, weapon="weapon:dagger", weaponAbility="DEX")
            table.say(QUESTION, "QUESTION")
            count = len(model.calls)
            assert table.call({}) == table.response and len(model.calls) == count
            db = sqlite3.connect((folder / "save/campaign.sqlite").as_uri() + "?mode=ro", uri=True)
            try:
                assert not db.execute("PRAGMA foreign_key_check").fetchall()
                assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
                assert db.execute("SELECT count(*),count(DISTINCT operation) FROM campaign_events").fetchone() == (4, 4)
            finally:
                db.close()
            return dict(model.observed, calls=model.calls, revision=table.view["revision"]), knowledge.mechanical_trace(table.trace)
        finally:
            model.shutdown()
            thread.join(timeout=2)
            knowledge.write_json(folder / "observed.json", model.observed)


def main():
    if not __debug__ or len(sys.argv) != 4:
        raise SystemExit(__doc__)
    home, root = (Path(p).resolve() for p in sys.argv[1:3])
    python = Path(sys.argv[3])
    assert python.is_absolute() and python.is_file() and (home / "bin/server-app").is_file()
    root.mkdir(mode=0o700)
    reports, baseline = {}, None
    for profile in ("off", "on", "missing"):
        report, trace = one(home, root / profile, python, profile)
        reports[profile] = report
        if baseline is None:
            baseline = trace
        assert trace == baseline, "Advice changed the observed game state"
        print(profile, json.dumps(report, ensure_ascii=False), flush=True)
    off, on, missing = reports.values()
    assert on["calls"] == off["calls"] == missing["calls"]
    assert not off["diagnostics"]
    assert any("INTERPRETER_UNAVAILABLE" in line for line in missing["diagnostics"])
    for profile in reports.values():
        assert set(profile["cards"] + profile["supplement"]) == {"spell:healing-word", "spell:cure-wounds", "weapon:dagger"}
    for key in ("topics", "tools", "cards", "supplement"):
        assert off[key] == missing[key]
    assert len(set(on["topics"])) == 6 > len(set(off["topics"]))
    assert len(on["tools"]) == 6 and any(":gear:" in x for x in on["tools"]) and any(":school:" in x for x in on["tools"])
    assert all(":env:" in x for x in off["tools"])
    assert on["cards"] == ["spell:cure-wounds", "weapon:dagger"]
    for scope in ("ARCHITECT", "CATALOG", "GM"):
        assert any(f"scope={scope} reason=IMPROVED" in line for line in on["diagnostics"]), scope
    knowledge.write_json(root / "report.json", dict(status="PASS", storyteller="SCRIPTED", optimizer="REAL_CP_SAT", profiles=reports))
    print("PASS packaged portfolios, provider call parity, receipts, unchanged mechanics and offline recovery")


if __name__ == "__main__":
    main()
