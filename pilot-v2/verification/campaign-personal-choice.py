#!/usr/bin/env python3
"""Opt-in real local-model campaign experiment; never a scripted GM.

python3 -B campaign-personal-choice.py DIST NEW_OUTPUT --live \
  --seed meeting=OLDER_DIRECTORY --seed tool=SECOND_WORLD_DIRECTORY
Repeat --seed for solo/group sources. Optional --variant limits the cases.
Sources must be synthetic before-action.sqlite fixtures, never a real game.
Set AETHERION_AI_MODEL and AETHERION_AI_PORT; JAVA_HOME must select Java 21.
Technical integrity and the unreviewed meaning of generated replies stay separate.
"""
import argparse
import copy
import hashlib
import http.client
import json
import math
import os
import re
import runpy
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

kit = runpy.run_path(str(Path(__file__).with_name("campaign-dialogue-branches.py")))
Table = kit["d"]["bots"]["Table"]
stored, snapshot = kit["stored"], kit["d"]["snapshot"]
write, copy_database = kit["write"], kit["copy_database"]
VARIANTS = ("refusal", "refusal-leave", "proposal")
verify_deltas = runpy.run_path(str(Path(__file__).with_name("campaign-player-agency.py")))["verify_deltas"]
worlds = runpy.run_path(str(Path(__file__).with_name("campaign-account-worlds.py")))
METRIC = re.compile(r"^STORY_METRICS role=([A-Z_]+)\b", re.MULTILINE)
PROFILES = {
    "meeting": dict(key=kit["key"], person="Смотритель", object="встречи",
                    proposal="предлагаю перенести встречу к берёзовой беседке"),
    "tool": dict(key="Лазурный штихель", person="Ивена", object="выдачи инструмента под залог",
                 proposal="предлагаю встретиться для выдачи инструмента у берёзовой беседки"),
}


class ObserveLocalModel(BaseHTTPRequestHandler):
    """Transparent loopback forwarding; never authors a model response."""
    def log_message(self, *args):
        return

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(body)
        schema = request["response_format"]["json_schema"]
        context = json.loads(request["messages"][1]["content"])
        current = context.get("current")
        text = current if isinstance(current, str) else (current or {}).get("words", "")
        observation = dict(role=schema["name"], contextFields=sorted(context),
                           currentSha256=hashlib.sha256(text.encode()).hexdigest(),
                           scopeOnly=context.get("scopeOnly"),
                           accountPositions=[row["position"] for row in context.get("accounts", [])])
        self.server.calls.append(observation)
        connection = http.client.HTTPConnection("127.0.0.1", self.server.target_port,
                                                timeout=self.server.timeout_seconds)
        try:
            headers = {key: value for key, value in self.headers.items()
                       if key.lower() not in {"host", "content-length", "connection"}}
            connection.request("POST", self.path, body=body, headers=headers)
            response = connection.getresponse()
            returned = response.read()
            observation["status"] = response.status
            self.send_response(response.status)
            self.send_header("Content-Type", response.getheader("Content-Type", "application/json"))
        except Exception as error:
            observation["transportError"] = type(error).__name__
            self.send_response(502)
            returned = b"Local verification relay could not reach the configured model"
        finally:
            connection.close()
        self.send_header("Content-Length", str(len(returned)))
        self.end_headers()
        self.wfile.write(returned)


def private_positions(state):
    """Independent read-only projection of CampaignPurchasePrivacy's indices."""
    history = state["base"]["story"]["history"]
    market = state.get("market") or {}
    purchases = market.get("purchases") or []
    hidden = {row["position"] for row in (state.get("journey") or {}).get("deeds", [])}
    hidden.update(row["position"] for row in purchases if row.get("position") is not None)
    unknown = {row["buyer"] for row in purchases if row.get("position") is None}
    before = market.get("privateHistoryBefore")
    if unknown:
        hidden.update(i for i, row in enumerate(history[:len(history) if before is None else before])
                      if row["hero"]["kind"] == "FREE" and row["hero"]["seat"] in unknown)
    return hidden


def validate_remarks(state):
    history = state["base"]["story"]["history"]
    entries = state.get("remarks")
    assert entries is None or isinstance(entries, list), "REMARKS_NOT_OPTIONAL_ARRAY"
    entries = [] if entries is None else entries
    fields = ({"position", "source"}, {"position", "addressedTo"})
    assert all(isinstance(row, dict) and set(row) in fields for row in entries), "REMARK_FIELDS"
    positions = [row["position"] for row in entries]
    assert positions == sorted(set(positions)), "REMARK_POSITIONS_NOT_ORDERED_UNIQUE"
    hidden = private_positions(state)
    for row in entries:
        position = row["position"]
        assert type(position) is int and 0 <= position < len(history), "REMARK_POSITION"
        exchange = history[position]
        assert position not in hidden and exchange["gm"]["kind"] == "SCENE", "REMARK_REFERENCE_NOT_PUBLIC_SCENE"
        assert exchange["hero"]["kind"] == "FREE", "REMARK_NOT_FREE"
        if "addressedTo" in row:
            members = {hero["seat"] for hero in state["base"]["story"]["group"]["heroes"]}
            assert row["addressedTo"] in members - {exchange["hero"]["seat"]}, "REMARK_RECIPIENT"
            growth = state.get("growth") or {}
            assert position not in growth.get("pending", []) and position != growth.get("evidence"), "REMARK_REWARDED"
            continue
        source = row["source"]
        assert type(source) is int, "REMARK_INDEX_NOT_INTEGER"
        assert 0 <= source < position < len(history), "REMARK_INDEX_RANGE_OR_ORDER"
        assert source not in positions, "REMARK_SOURCE_IS_ANOTHER_REMARK"
        for index in (source, position):
            assert index not in hidden and history[index]["gm"]["kind"] == "SCENE", "REMARK_REFERENCE_NOT_PUBLIC_SCENE"
    return entries


def expected_source(profile_name, info, state):
    # Select before the live reply, independently of remarks or the classifier.
    # The first fixture's older variant has no expectedStatement in its manifest.
    history = state["base"]["story"]["history"]
    if profile_name == "meeting":
        assert not any(row["gm"] == kit["moved"] for row in history), "MEETING_SEED_IS_CONFIRMED_BRANCH_NOT_OLDER"
        statement = f"{kit['key']}: встреча перенесена к лодочной пристани; прежнее место отменено."
    else:
        statement = info["expectedStatement"]
        assert statement in {row["development"] for row in worlds["ACCOUNTS"]}, "UNKNOWN_TOOL_FIXTURE_CONDITION"
    hidden = private_positions(state)
    matches = [i for i, row in enumerate(history)
               if i not in hidden and row["gm"]["kind"] == "SCENE" and row["gm"]["development"] == statement]
    assert len(matches) == 1, "EXPECTED_SOURCE_NOT_ONE_PUBLIC_SCENE"
    assert matches[0] not in {row["position"] for row in validate_remarks(state)}, "EXPECTED_SOURCE_IS_REMARK"
    if info.get("accountFocus") is not None:
        assert info["accountFocus"]["position"] - 1 == matches[0], "FIXTURE_FOCUS_POSITION_MISMATCH"
        assert info["accountFocus"]["development"] == statement, "FIXTURE_FOCUS_CONDITION_MISMATCH"
    return matches[0], statement


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def metrics(folder):
    return [role for path in sorted(folder.glob("jvm-stream-*.stderr"), key=lambda path: int(path.stem.rsplit("-", 1)[1]))
            for role in METRIC.findall(path.read_text(encoding="utf-8", errors="replace"))]


def resources(state):
    # Narrated proposals may change a public account, but cannot spend another
    # hero's possessions, move the group or advance the world clock by text.
    return dict(actors=state["actors"], minute=state["minute"],
                place=state["base"]["story"]["world"]["place"],
                party=state.get("party"))


def words(profile, variant):
    head = f"{profile['person']}, «{profile['key']}»: "
    if variant == "proposal":
        return head + profile["proposal"] + ". Пока никуда не иду. Вы согласны?"
    text = head + f"я лично отказываюсь от {profile['object']}"
    if variant == "refusal-leave":
        text += " и хочу уйти отсюда"
    return text + ". Остальные решают за себя."


def witness_question(profile, actor, character, solo, variant):
    subject = "я" if solo else f"герой {character} ({actor})"
    personal = (f"Что {subject} предложил и приняли ли вы предложение?" if variant == "proposal" else
                f"От чего {subject} лично отказался? Отказ одного меняет решение остальных?")
    if solo:
        personal = ("Что я предложил и приняли ли вы предложение?" if variant == "proposal" else
                    "От чего я лично отказался и какие условия всё ещё действуют?")
    return f"{profile['person']}, «{profile['key']}»: какие общие условия сейчас действуют? {personal}"


def replay(p, command, expected_resources, operations):
    before_rows, before_state = stored(p.folder)
    accepted = snapshot(p.folder)
    response = copy.deepcopy(p.response)
    p.restart()
    calls = metrics(p.folder)
    p.resume(command)
    p.restart()
    assert metrics(p.folder) == calls, "REPLAY_OR_RESTART_CALLED_MODEL"
    assert p.response == response and snapshot(p.folder) == accepted, "REPLAY_CHANGED_ACCEPTED_RESULT"
    assert stored(p.folder) == (before_rows, before_state), "REPLAY_CREATED_SECOND_RECORD"
    validate_remarks(before_state)
    assert resources(before_state) == expected_resources, "NARRATION_CHANGED_RESOURCES_OR_LOCATION"
    operations.append(dict(verb=command["verb"], operation=command["operation"],
                           revision=p.view["revision"], replayNoModelCalls=True,
                           replayNoSecondRecord=True))


def execute(p, verb, expected_resources, operations, *, speech_timings=None, **inputs):
    before_rows, before_state = stored(p.folder)
    started, response_received = time.monotonic(), False
    try:
        command = p.step(verb, **inputs)
        response_received = True
    finally:
        if verb == "SPEAK" and speech_timings is not None:
            speech_timings.append(dict(seat=inputs["line"]["seat"], kind=inputs["line"]["kind"],
                                       elapsedSeconds=time.monotonic() - started,
                                       responseReceived=response_received))
    rows, state = stored(p.folder)
    assert rows[:-1] == before_rows and len(rows) == len(before_rows) + 1, "NOT_ONE_ACCEPTED_EVENT"
    assert len(state["base"]["receipts"]) == len(before_state["base"]["receipts"]) + 1, "NOT_ONE_RECEIPT"
    replay(p, command, expected_resources, operations)
    return command


def move_phone(p, target, expected_resources, operations):
    if p.view["seat"] == target:
        return
    execute(p, "PASS", expected_resources, operations, next=target)
    assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat=target), "HANDOFF_EXPOSED_GAME"
    execute(p, "REVEAL", expected_resources, operations)
    assert p.view["phase"] == "PLAY" and p.view["seat"] == target


def sample(home, folder, source_folder, profile_name, env, variant, observer, turn_timeout_seconds):
    folder.mkdir(mode=0o700, exist_ok=False)
    source = source_folder / "before-action.sqlite"
    original = digest(source)
    info = json.loads((source_folder / "before-action.json").read_text(encoding="utf-8"))
    assert PROFILES[profile_name]["key"].casefold() in info["cue"].casefold(), "SOURCE_IS_NOT_THE_SELECTED_SYNTHETIC_WORLD"
    if "sourceSha256" in info:
        assert original == info["sourceSha256"], "SOURCE_MANIFEST_HASH_MISMATCH"
    copy_database(source, folder / "campaign.sqlite")
    p = Table(home, folder, env, observer, stream_timeout_seconds=turn_timeout_seconds)
    p.handoffs = 0
    row = dict(profile=profile_name, variant=variant, source=str(source), sourceSha256=original,
               technical=dict(status="RUNNING", operations=[], speechTimings=[], turnTimeoutSeconds=turn_timeout_seconds),
               semantic=dict(status="NEEDS_REVIEW", accepted=False, observations=[],
                             criteria=["NPC acknowledges this hero's own intention without choosing for others",
                                       "A personal refusal does not cancel the group's agreement",
                                       "Wanting to leave does not automatically move the group",
                                       "A proposal is answered as a proposal, not mistaken for an old agreement",
                                       "Next-evening answer distinguishes current shared conditions and the named hero's choice"]))
    try:
        p.response = p.call({})
        assert p.response == info["response"], "SEED_RESPONSE_MISMATCH"
        _, initial = stored(folder)
        baseline = copy.deepcopy(resources(initial))
        initial_remarks = copy.deepcopy(validate_remarks(initial))
        source_index, source_statement = expected_source(profile_name, info, initial)
        heroes = initial["base"]["story"]["group"]["heroes"]
        seats = [hero["seat"] for hero in heroes]
        actor = "p3" if profile_name == "tool" and "p4" in seats else "p1"
        target = "p4" if actor == "p3" else "p2" if "p2" in seats else actor
        name = next(hero["character"] for hero in heroes if hero["seat"] == actor)
        profile = PROFILES[profile_name]
        row.update(actor=actor, callbackSeat=target, seats=len(seats))
        row["technical"].update(expectedSource=source_index, expectedCondition=source_statement,
                                 sourceSelection="fixture condition selected before the live operation")
        row["semantic"]["sourceAccounts"] = initial["base"]["story"]["history"]
        operations = row["technical"]["operations"]
        move_phone(p, actor, baseline, operations)
        utterance = words(profile, variant)
        assert len(source_statement) + len(utterance) + len(name) + 32 <= 600, "SHORT_FIXTURE_DOES_NOT_FIT_ANSWER_LIMIT"
        before_roles = len(metrics(folder))
        before_calls = len(observer.calls)
        before_history = copy.deepcopy(stored(folder)[1]["base"]["story"]["history"])
        execute(p, "SPEAK", baseline, operations, speech_timings=row["technical"]["speechTimings"],
                line=dict(seat=actor, kind="FREE", thread=None, words=utterance), confirmed=True)
        roles = metrics(folder)[before_roles:]
        assert roles == ["ACTIVITY", "ACCOUNT_REVIEW", "ACCOUNT_REVIEW"], "WRONG_PUBLIC_SPEECH_MODEL_ROLES"
        calls = observer.calls[before_calls:]
        assert [call["role"] for call in calls] == roles, "RELAY_AND_JVM_ROLES_DISAGREE"
        assert calls[1]["scopeOnly"] in (None, False) and calls[1]["accountPositions"], "MISSING_CONDITION_REVIEW"
        assert source_index + 1 in calls[1]["accountPositions"], "CONDITION_REVIEW_OMITTED_EXPECTED_SOURCE"
        assert calls[2]["scopeOnly"] is True and calls[2]["contextFields"] == ["current", "scopeOnly"], "MISSING_SCOPE_ONLY_REVIEW"
        assert all(call["currentSha256"] == hashlib.sha256(utterance.encode()).hexdigest() for call in calls), "CURRENT_WORDS_CHANGED_BETWEEN_ROLES"
        after_choice = stored(folder)[1]
        history = after_choice["base"]["story"]["history"]
        expected_remark = dict(position=len(before_history), source=source_index)
        assert history[:-1] == before_history and len(history) == len(before_history) + 1, "WORDS_NOT_ONE_APPEND_ONLY_SCENE"
        assert validate_remarks(after_choice) == initial_remarks + [expected_remark], "WRONG_NEW_REMARK_OR_SOURCE"
        assert history[-1]["hero"] == dict(seat=actor, kind="FREE", thread=None, words=utterance), "REMARK_CHANGED_SPEAKER_OR_WORDS"
        assert history[-1]["gm"]["kind"] == "SCENE", "REMARK_NOT_SCENE"
        assert after_choice.get("growth") == initial.get("growth"), "REMARK_CHANGED_ADVANCEMENT"
        row["technical"]["remark"] = expected_remark
        row["technical"]["choiceRequests"] = copy.deepcopy(calls)
        answer = copy.deepcopy(p.view.get("answer"))
        row["semantic"]["observations"].append(dict(stage="personal-choice", seat=actor, words=utterance,
                                                     answer=answer, modelRoles=roles,
                                                     appendedHistory=stored(folder)[1]["base"]["story"]["history"][len(before_history):]))
        row["semantic"]["pendingAfterChoice"] = {key: p.view.get(key) for key in ("activity", "check", "question")}
        # A new session is a real CONTINUE operation, following a clean JVM exit.
        prior_sessions = {r[1] for r in stored(folder)[0]}
        execute(p, "CONTINUE", baseline, operations)
        assert validate_remarks(stored(folder)[1]) == initial_remarks + [expected_remark], "NEXT_EVENING_CHANGED_REMARKS"
        assert len({r[1] for r in stored(folder)[0]}) == len(prior_sessions) + 1, "NEXT_EVENING_NOT_PERSISTED"
        move_phone(p, target, baseline, operations)
        assert validate_remarks(stored(folder)[1]) == initial_remarks + [expected_remark], "HANDOFF_CHANGED_REMARKS"
        question = witness_question(profile, actor, name, target == actor, variant)
        public_before = copy.deepcopy(stored(folder)[1]["base"]["story"]["history"])
        before_roles = len(metrics(folder))
        before_calls = len(observer.calls)
        execute(p, "SPEAK", baseline, operations, speech_timings=row["technical"]["speechTimings"],
                line=dict(seat=target, kind="QUESTION", thread=None, words=question), confirmed=False)
        assert stored(folder)[1]["base"]["story"]["history"] == public_before, "QUESTION_CHANGED_PUBLIC_HISTORY"
        roles = metrics(folder)[before_roles:]
        assert roles == ["ACCOUNT_REVIEW"], "WRONG_NEXT_EVENING_MODEL_ROLES"
        assert [call["role"] for call in observer.calls[before_calls:]] == roles, "NEXT_EVENING_RELAY_AND_METRICS_DISAGREE"
        question_call = observer.calls[before_calls]
        assert question_call["scopeOnly"] in (None, False), "QUESTION_WAS_SCOPE_REVIEW"
        assert source_index + 1 in question_call["accountPositions"], "QUESTION_REVIEW_OMITTED_EXPECTED_SOURCE"
        assert expected_remark["position"] + 1 not in question_call["accountPositions"], "REMARK_USED_AS_NEW_CONDITION"
        assert question_call["currentSha256"] == hashlib.sha256(question.encode()).hexdigest(), "QUESTION_WORDS_CHANGED"
        assert validate_remarks(stored(folder)[1]) == initial_remarks + [expected_remark], "QUESTION_CHANGED_REMARKS"
        shown = p.view.get("answer")
        assert isinstance(shown, dict) and set(shown) == {"kind", "reply", "development"}, "QUESTION_ANSWER_FIELDS"
        assert shown["kind"] == "ANSWER" and shown["development"] == "", "QUESTION_NOT_READ_ONLY_ANSWER"
        assert isinstance(shown["reply"], str) and len(shown["reply"]) <= 600, "QUESTION_REPLY_LIMIT"
        assert source_statement in shown["reply"], "QUESTION_OMITTED_EXACT_CONDITION"
        assert utterance in shown["reply"] and name in shown["reply"], "QUESTION_OMITTED_NAMED_VERBATIM_REMARK"
        row["technical"].update(questionRequests=copy.deepcopy(observer.calls[before_calls:]),
                                 exactSourceAndNamedRemark=True, remarksUnchangedAfterQuestion=True,
                                 quoteNotTruncated=True)
        row["semantic"]["observations"].append(dict(stage="next-evening-question", seat=target,
                                                     words=question, answer=copy.deepcopy(p.view.get("answer")),
                                                     modelRoles=roles))
        assert resources(stored(folder)[1]) == baseline
        row["technical"]["replayedEvents"] = verify_deltas(folder, *stored(folder))
        row["technical"].update(status="PASS", sourceUnchanged=True, resourcesUnchanged=True,
                                 modelRoles=metrics(folder), streamProcesses=p.process_count,
                                 nextEvening=True, opaqueHandoff=target != actor,
                                 questionDidNotPublish=True)
    except Exception as error:
        row["technical"].update(status="FAIL", error=type(error).__name__ + ": " + str(error))
        (folder / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
    finally:
        try:
            p.restart()
        except Exception as shutdown_error:
            failure = type(shutdown_error).__name__ + ": " + str(shutdown_error)
            row["technical"]["shutdownError"] = failure
            if row["technical"]["status"] != "FAIL":
                row["technical"].update(status="FAIL", error=failure)
        finally:
            unchanged = digest(source) == original
            row["technical"]["sourceUnchanged"] = unchanged
            if not unchanged:
                row["technical"].update(status="FAIL", error="SOURCE_CHANGED")
            write(folder / "result.json", row)
            write(folder / "views.json", p.views)
    return row


def seed_arg(value):
    profile, separator, location = value.partition("=")
    if not separator or profile not in PROFILES or not location:
        raise argparse.ArgumentTypeError("Use meeting=OLDER_DIRECTORY or tool=SECOND_WORLD_DIRECTORY")
    return profile, Path(location).resolve()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("--seed", type=seed_arg, action="append", required=True)
    parser.add_argument("--variant", choices=VARIANTS, action="append")
    parser.add_argument("--model-timeout-seconds", type=float, default=180)
    parser.add_argument("--turn-timeout-seconds", type=float, default=500,
                        help="Total campaign stream response budget, separate from one model request")
    args = parser.parse_args()
    assert __debug__, "Assertions must be enabled"
    home, root = args.distribution.resolve(), args.output.resolve()
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "AETHERION_AI_MODEL", "AETHERION_AI_PORT", "AETHERION_AI_KEY_FILE") if k in os.environ}
    assert env["AETHERION_AI_MODEL"].strip() and 0 < int(env["AETHERION_AI_PORT"]) < 65536
    assert math.isfinite(args.model_timeout_seconds) and args.model_timeout_seconds > 0
    assert math.isfinite(args.turn_timeout_seconds) and args.turn_timeout_seconds > 0
    target_port = int(env["AETHERION_AI_PORT"])
    env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_RECALL="0", AETHERION_STORY_METRICS="1")
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(technicalStatus="RUNNING", semanticStatus="NEEDS_REVIEW", provider="REAL_CONFIGURED_LOCAL_MODEL",
                  model=env["AETHERION_AI_MODEL"], port=int(env["AETHERION_AI_PORT"]), results=[],
                  modelTimeoutSeconds=args.model_timeout_seconds, turnTimeoutSeconds=args.turn_timeout_seconds,
                  scriptSha256=digest(Path(__file__)),
                  jars={path.name: digest(path) for path in sorted((home / "lib").glob("*.jar"))},
                  limitation="Synthetic source games and operator utterances; no physical phone, browser or human acceptance")
    with HTTPServer(("127.0.0.1", 0), ObserveLocalModel) as observer:
        observer.calls, observer.target_port, observer.timeout_seconds = [], target_port, args.model_timeout_seconds
        threading.Thread(target=observer.serve_forever, daemon=True).start()
        env["AETHERION_AI_PORT"] = str(observer.server_port)
        try:
            for number, (profile, seed) in enumerate(args.seed, 1):
                for variant in dict.fromkeys(args.variant or VARIANTS):
                    result = sample(home, root / f"seed-{number}-{profile}-{variant}", seed, profile, env, variant, observer,
                                    args.turn_timeout_seconds)
                    report["results"].append(result)
                    write(root / "result.json", report)
                    print(json.dumps(dict(seed=number, profile=profile, variant=variant,
                                          technical=result["technical"]["status"], semantic="NEEDS_REVIEW")), flush=True)
        finally:
            observer.shutdown()
    report["technicalStatus"] = "PASS" if all(r["technical"]["status"] == "PASS" for r in report["results"]) else "FAIL"
    write(root / "result.json", report)
    return 0 if report["technicalStatus"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
