#!/usr/bin/env python3
"""ADR-0071 packaged CLI proof with a synthetic localhost provider.
Usage: python3 -B campaign-tools.py DIST NEW_OUTPUT_DIRECTORY [--public-indexes]
Retains isolated saves, requests and receipts. No live model or Gradle. Only --public-indexes permits fixed public 2024 index GETs.
Every command/replay starts a fresh JVM. Existing output directories are refused.
"""
import importlib.util
import json
import os
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("tools_knowledge", Path(__file__).with_name("campaign-knowledge.py"))
knowledge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(knowledge)
reference, history, tides = knowledge.reference, knowledge.history, knowledge.tides
write_json = knowledge.write_json
QUESTION = "Как работает Истощение в бою?"
GEAR = "Как работает Кинжал?"
NETWORK_CHOICES = ("OPEN5E:EQUIPMENT", "DND5E_API:EQUIPMENT")
INVALID = "MCP_CATALOG:env:forest'; SELECT * FROM campaign; --"
CONFIG = dict(schemaVersion=2, gm=True, architect=True, operatorMcp=False, dnd5eApi=False,
              open5e=False, gmTools=True, architectTools=True, rulesMcp=True, catalogMcp=True)


def check_observation(role, context, selected):
    observation = context.get("toolObservation")
    if selected is None:
        assert observation is None, "Disabled tools produced an observation"
        return
    if selected in ("SKIP", INVALID):
        tool, status = ("SKIP", "SKIPPED") if selected == "SKIP" else ("NONE", "INVALID")
        assert type(observation) is dict and observation["tool"] == tool and observation["status"] == status
        assert "result" not in observation, "Skipped/invalid choice executed a lookup"
        return
    assert type(observation) is dict, "Primary role missed its tool observation"
    assert observation["tool"] == selected.split(":", 1)[0]
    assert observation["status"] == "OK", observation
    result = observation["result"]
    assert type(result) is dict and result, "Tool result is not a typed object"
    if selected == "LOCAL_IDEAS:SUPPLY":
        assert result["kind"] == "OPTIONAL_QUESTIONS"
        assert len(result["alternatives"]) == 2
        assert all(len(pair) == 2 and all(q.endswith("?") for q in pair) for pair in result["alternatives"])
        assert all(a != b for a, b in zip(*result["alternatives"]))
    elif selected in NETWORK_CHOICES:
        assert result == {"identityCandidatesOnly": ["weapon:dagger"], "authority": "LOCAL_ONLY"}, result
    elif role == "GM":
        assert "EXHAUSTION" in json.dumps(result), "Wrong rules topic"
    else:
        matches = result["matches"]
        assert type(matches) is list and 1 <= len(matches) <= 3
        assert type(result["total"]) is int and result["total"] >= len(matches)
        assert all(type(row) is dict and set(row) == {"id", "name"} and
                   all(type(value) is str and value.strip() for value in row.values()) for row in matches)
        assert len({row["id"] for row in matches}) == len(matches), "Duplicate catalog identities"


class Provider(history.Provider):
    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = request["response_format"]["json_schema"]
        role = schema["name"]
        number = len(self.server.calls) + 1
        self.server.calls.append(role)
        write_json(self.server.root / "model-requests" / f"{number:03d}-{role}.json", request)
        try:
            assert self.client_address[0] == "127.0.0.1"
            context = json.loads(request["messages"][1]["content"])
            system = request["messages"][0]["content"]
            planning = "knowledgeMenu" in context
            self.server.phases.append(dict(role=role, phase="PLAN" if planning else "PRIMARY"))
            assert role in ("GM", "ARCHITECT", "ACCOUNT_REVIEW"), "Unexpected role or recursive tool request"
            if role == "ACCOUNT_REVIEW":
                assert not planning and self.server.pending is None, "Review cannot plan or consume a tool request"
                words = GEAR if self.server.selection in NETWORK_CHOICES else QUESTION
                result = tides.witness_source(context, schema, words)
            elif planning:
                assert self.server.enabled, "Disabled tools added a planning pass"
                assert self.server.pending is None, "Recursive planning pass"
                menu = context["knowledgeMenu"]
                assert type(menu) is list and all(type(key) is str for key in menu)
                assert len(menu) == len(set(menu)) and "SKIP" in menu
                if not self.server.network:
                    assert not any(key.startswith(("DND5E_API:", "OPEN5E:")) for key in menu)
                assert "knowledgeMenu" in system and "SKIP" in system and "SQL" in system
                assert ("ИИ-Архитектор" if role == "ARCHITECT" else "ИИ-ГМ") in system
                assert ("Лесное поселение" if role == "ARCHITECT" else "Спор о прерывании") in system
                selected = self.server.focus if role == "ARCHITECT" else self.server.selection
                if self.server.focus.startswith("LOCAL_IDEAS"):
                    assert any(k.startswith("LOCAL_IDEAS:") for k in menu) == (role == "ARCHITECT")
                if selected != INVALID:
                    assert selected in menu, (selected, menu)
                else:
                    assert selected not in menu, "Negative request unexpectedly admitted"
                assert set(schema["schema"]["properties"]) == {"request"}
                assert schema["schema"]["properties"]["request"]["enum"] == menu
                self.server.pending = (role, selected)
                result = dict(request=selected)
            else:
                selected = None
                if self.server.enabled:
                    assert self.server.pending is not None, "Primary role lacks its planning pass"
                    pending_role, selected = self.server.pending
                    assert pending_role == role, "Planner changed role"
                    self.server.pending = None
                check_observation(role, context, selected)
                if selected is not None:
                    assert "Прочти toolObservation" in system and "Никаких новых вызовов" in system
                if role == "GM":
                    assert context["current"]["words"] == (GEAR if selected in NETWORK_CHOICES else QUESTION)
                    assert context.get("articleKeys"), "Explanation omitted server-owned article choices"
                    key = "weapon:dagger" if selected in NETWORK_CHOICES else context["articleKeys"][0]
                    assert key in context["articleKeys"]
                    result = dict(kind="ANSWER", reply=key, development="")
                else:
                    result = knowledge.answer(role, context)
                result = {key: result[key] for key in schema["schema"]["properties"]}
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(result)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(dict(index=number, role=role, failure=type(error).__name__ + ": " + str(error)))
            body = b"Synthetic directed-tool provider failed"
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def scenario(p, report):
    p.step("CREATE", starter="p1", heroes=[dict(seat="p1", character="Ива", basis="BARD", skin=None)],
           premise=knowledge.PREMISE)
    p.step("ACCEPT")
    p.step("SHEET", **tides.SHEET, classSkills=["PERCEPTION", "PERSUASION", "INSIGHT"], spells=[tides.WORD],
           preparedCureWounds=True, weapon="weapon:dagger", weaponAbility="DEX")
    selections = ("MCP_RULES:EXHAUSTION", "SKIP", INVALID)
    if p.model.network and p.model.enabled:
        selections += NETWORK_CHOICES
    for selection in selections:
        p.model.selection = selection
        before = len(p.model.calls)
        catalogs = reference.catalog(p.home)
        query = GEAR if selection in NETWORK_CHOICES else QUESTION
        command = p.say(query, "QUESTION")
        assert p.model.calls[before:] == ["ACCOUNT_REVIEW"] + ["GM"] * (2 if p.model.enabled else 1)
        assert p.view["answer"]["kind"] == "ANSWER"
        expected_text = "Кинжал" if selection in NETWORK_CHOICES else "5 футов из скорости"
        assert expected_text in p.view["answer"]["reply"], p.view["answer"]
        p.resume(command)
        assert p.read_only({}) == p.response
        assert p.read_only(command) == p.response
        assert reference.catalog(p.home) == catalogs, "Tool request changed packaged catalogs"
        report["checks"].append(selection + ": primary answer, restart and replay; no extra model calls")
    # Reject a client-supplied tool/SQL request before the model or save can change.
    invalid = p.command("SPEAK", line=dict(seat="p1", kind="QUESTION", thread=None, words=QUESTION), confirmed=False)
    invalid["toolRequest"] = INVALID
    p.read_only(invalid, 400)
    assert not p.model.failures, p.model.failures
    assert p.model.pending is None
    expected = (1 + len(selections)) * (2 if p.model.enabled else 1) + len(selections)
    assert len(p.model.calls) == expected, p.model.calls
    assert len(p.metrics) == expected, "Metrics omitted or added dispatches"


def main():
    network = sys.argv[3:] == ["--public-indexes"]
    if len(sys.argv) != 3 and not network:
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:3])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700)
    report = dict(status="FAILED", provider="SCRIPTED_LOCALHOST", scope="SERVER_CLI", publicIndexes=network, distribution=str(home),
                  profiles={}, catalogSha256=reference.catalog(home),
                  jars={p.name: reference.digest(p) for p in sorted((home / "lib").glob("*.jar"))},
                  acceptance="Synthetic tool delivery only; no live model, browser, physical table or human acceptance")
    try:
        for name, enabled in (("enabled", True), ("ideas", True), ("disabled", False)):
            folder = root / name
            folder.mkdir(mode=0o700)
            (folder / "tmp").mkdir(mode=0o700)
            (folder / "model-requests").mkdir(mode=0o700)
            config = dict(CONFIG, gmTools=enabled, architectTools=enabled, dnd5eApi=network, open5e=network)
            if name == "ideas":
                config.update(architectIdeas=True, dnd5eApi=False, open5e=False)
            write_json(folder / "profile.json", config)
            env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
            env.update(HOME=str(folder), JAVA_OPTS=f'-Djava.io.tmpdir="{folder / "tmp"}" -Duser.home="{folder}"',
                       AETHERION_KNOWLEDGE_CONFIG=str(folder / "profile.json"), AETHERION_AI_MODEL="scripted-directed-tools",
                       AETHERION_STORY_METRICS="1", AETHERION_RECALL="0")
            model = HTTPServer(("127.0.0.1", 0), Provider)
            model.calls, model.failures, model.phases, model.pending = [], [], [], None
            model.network = network and name != "ideas"
            model.focus = "LOCAL_IDEAS:SUPPLY" if name == "ideas" else "MCP_CATALOG:env:forest"
            model.enabled, model.root, model.selection = enabled, folder, "MCP_RULES:EXHAUSTION"
            threading.Thread(target=model.serve_forever, daemon=True).start()
            env["AETHERION_AI_PORT"] = str(model.server_port)
            p = knowledge.Knowledge(home, folder / "save", env, model)
            p.metrics, p.reads = [], []
            result = dict(status="FAILED", config=config, checks=[])
            report["profiles"][name] = result
            try:
                scenario(p, result)
                result["status"] = "PASS"
            except Exception as error:
                result["failure"] = type(error).__name__ + ": " + str(error)
                raise
            finally:
                model.shutdown()
                model.server_close()
                result.update(roles=model.calls, phases=model.phases, providerFailures=model.failures,
                              metrics=p.metrics, reads=p.reads, databaseSha256=history.fingerprint(p.folder), lastResponse=p.response)
                write_json(folder / "gameplay.json", p.trace)
                write_json(root / "tools.json", report)
            print(name, "PASS", len(model.calls), "dispatches", flush=True)
        assert reference.catalog(home) == report["catalogSha256"]
        report["status"] = "PASS"
    finally:
        write_json(root / "tools.json", report)
    print("PASS: packaged role planning, Architect ideas, typed MCP observations, SKIP, invalid choice, disabled profile and restart/replay")


if __name__ == "__main__":
    main()
