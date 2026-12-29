#!/usr/bin/env python3
"""Two autonomous synthetic seats, a local GM and real voice services. No human or device verdict.

python3 -B verification/campaign-spoken-table.py DIST NEW_DIR --premise '...'
Use --design FILE for a frozen synthetic design from a previous run. The source
is never a save. AETHERION_AI_MODEL, AETHERION_AI_PORT and AETHERION_SPEECH_PORT
select loopback services. AETHERION_WORLD_SOURCES=wiki opts into the same source
search as the application. Only use fictional, non-private test worlds.
"""
import argparse
import hashlib
import json
import os
import re
import runpy
import subprocess
import urllib.request
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
live = runpy.run_path(str(HERE / "campaign-free-table-live.py"))
rebuke = runpy.run_path(str(HERE / "campaign-hellish-rebuke.py"))
bots, stored, metrics = (live[k] for k in ("bots", "stored", "metrics"))
SEATS = {
    "p1": ("Ольха", "WARLOCK", "Узнай личную историю обитателя и помоги ему найти собственное решение."),
    "p2": ("Ерофей", "FIGHTER", "Проверяй первое впечатление. Будь готов передумать, ищи возможность помочь делом."),
}
TEXT = dict(type="string")
TASKS = {
    "turn": ("Выбери ход от первого лица до 160 знаков. FREE — действие или разговор. QUESTION — личный вопрос ведущему.",
             {"kind": ["FREE", "QUESTION"], "words": TEXT}),
    "proposal": ("Подтверди только собственный замысел, если согласен с предложением.", {"choice": ["CONFIRM", "CANCEL"]}),
    "decision": ("Что ты сейчас хочешь? Запиши в next свой конкретный следующий ход, если он нужен, иначе пустую строку. "
                 "Потом выбери CONTINUE для хода, PAUSE для перерыва или END_STORY для окончательной развязки. "
                 "Если выбираешь END_STORY, назови уже произошедшую развязку, которую ты принимаешь, в ending. "
                 "Не закрывай партию из-за длительности проверки.",
                 {"next": TEXT, "ending": TEXT, "choice": ["CONTINUE", "PAUSE", "END_STORY"]}),
    "confirm": ("Проверь по событиям, действительно ли твой итог уже наступил. SIGN завершает историю. "
                "Если ещё хочешь что-то сделать, итог выдуман или нужна только пауза, выбери DECLINE.",
                {"choice": ["DECLINE", "SIGN"]}),
}


def decide(env, seat, task, state):
    name, _, purpose = SEATS[seat]
    instruction, fields = TASKS[task]
    properties = {k: dict(type="string", enum=v) if isinstance(v, list) else v for k, v in fields.items()}
    schema = dict(type="object", properties=properties, required=list(fields), additionalProperties=False)
    system = (f"Ты {name}, один игрок в мирной настольной партии. {purpose} Не играй за других. "
              "Развивай события, не придумывай исходы и вещи. " + instruction)
    payload = dict(model=env["AETHERION_AI_MODEL"], temperature=0.78, max_tokens=280,
                   chat_template_kwargs=dict(enable_thinking=False),
                   messages=[dict(role="system", content=system),
                             dict(role="user", content=json.dumps(state, ensure_ascii=False))],
                   response_format=dict(type="json_schema", json_schema=dict(name="player", strict=True, schema=schema)))
    url = "http://127.0.0.1:" + env["AETHERION_AI_PORT"] + "/v1/chat/completions"
    request = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=100) as reply:
        answer = json.loads(json.load(reply)["choices"][0]["message"]["content"])
    assert set(answer) == set(fields)
    for key, spec in fields.items():
        assert isinstance(answer[key], str) and (not isinstance(spec, list) or answer[key] in spec)
    return answer


def bridge(table, operation, **payload):
    result = subprocess.run(["node", str(HERE / "campaign-spoken-table.mjs")], check=True,
                            env=table.env, cwd=table.folder, timeout=400, stdout=subprocess.PIPE,
                            input=json.dumps(dict(operation=operation, response=table.response, **payload)).encode())
    return json.loads(result.stdout)


def record(table, **entry):
    with (table.folder / "review.jsonl").open("a") as log:
        print(json.dumps(entry, ensure_ascii=False), file=log)


def replay(table, command):
    before = metrics(table.folder)
    table.resume(command)
    assert metrics(table.folder) == before


def ending(table, states):
    choices = {s: decide(table.env, s, "decision", states[s]) for s in SEATS}
    record(table, decisions=choices)
    if any(v["choice"] == "PAUSE" for v in choices.values()):
        return "PAUSE"
    if any(v["choice"] != "END_STORY" or v["next"].strip() or not v["ending"].strip() for v in choices.values()):
        return "CONTINUE"
    replay(table, table.step("FINALE", decision="PROPOSE"))
    for index in range(len(SEATS)):
        seat = table.view["seat"]
        action = decide(table.env, seat, "confirm", dict(states[seat], myEnding=choices[seat]["ending"]))["choice"]
        record(table, seat=seat, confirmation=action)
        command = table.step("FINALE", decision=action, **({"words": ""} if action == "SIGN" else {}))
        replay(table, command)
        if action == "DECLINE":
            assert not table.view.get("finale")
            return "CONTINUE"
        if not index:
            assert set(table.view) == {"revision", "seat", "phase"} and table.view["phase"] == "HANDOFF"
            table.step("REVEAL")
    assert table.view["finale"]["stage"] == "CLOSED"
    live["verify_resume"](table, command)
    record(table, finaleVoice=bridge(table, "narrator"))
    return "CLOSED"


def spoken_turn(table, seat, state):
    move = decide(table.env, seat, "turn", state)
    original = " ".join(move["words"].split())
    assert 1 <= len(original) <= 400
    microphone_revision = table.view["revision"]
    heard = bridge(table, "player", words=original)["text"]
    # Emulate the review screen. A bot restores its own intended text if recognition differed.
    normal = lambda s: re.findall(r"\w+", s.casefold().replace("ё", "е"))
    corrected = normal(original) != normal(heard) or not 1 <= len(heard) <= 400 or not heard.isprintable()
    move["words"] = original if corrected else heard
    assert normal(move["words"]) == normal(original)
    wire = dict(seat=seat, kind=move["kind"], thread=None, words=move["words"])
    command = table.command("SPEAK", line=wire, confirmed=move["kind"] != "QUESTION")
    for attempt in range(1, 4):
        before = stored(table.folder)
        try:
            sent = table.say(**move)
            assert table.request_bytes(sent) == table.request_bytes(command)
            break
        except AssertionError as error:
            info = error.args[0] if error.args else None
            if not isinstance(info, tuple) or len(info) < 3 or info[2].get("status") != 503:
                raise
            assert stored(table.folder) == before
            record(table, retry=attempt, revision=table.view["revision"])
            if attempt == 3:
                raise
            table.resume()
    replay(table, command)
    if table.view.get("plan"):
        command = table.step("ROLL")
        replay(table, command)
    if table.view.get("activity"):
        activity = table.view["activity"]
        action = decide(table.env, seat, "proposal", dict(move=move, proposal=activity))["choice"]
        if action == "CONFIRM" and activity["kind"] not in ("AID", "SHORT", "LONG"):
            raise RuntimeError("Unsupported specialized activity: " + activity["kind"])
        command = table.step(action)
        replay(table, command)
    answer = table.view.get("answer") or {}
    voice = bridge(table, "narrator")
    if answer.get("kind") == "SCENE":
        assert voice["parts"] > 0
    if answer.get("kind") == "ANSWER" and not table.view.get("ruleAnswer"):
        assert voice["parts"] == 0
    record(table, seat=seat, intended=original, recognized=heard, corrected=corrected, move=move,
           microphoneRevision=microphone_revision,
           answer=answer, voice=voice, attempts=attempt, revision=table.view["revision"])
    if table.view.get("rest") is not None:
        rest_driver = runpy.run_path(str(HERE / "campaign-spoken-rest.py"))["resolve_rest"]
        command = rest_driver(table,
            lambda proposal: decide(table.env, seat, "proposal", dict(move=move, proposal=proposal))["choice"],
            replay, record)
    if table.view.get("pending"):
        command = table.step("CANCEL")
        replay(table, command)
        record(table, clarificationWithdrawn=True)
    assert not table.view.get("activity")
    return command, move, answer


def play(table, args):
    if args.design:
        design = json.loads(args.design.read_text())
    else:
        design = bridge(table, "design", premise=args.premise)
    assert set(design) == {"worldTerms", "premise"}
    (table.folder / "design.json").write_text(json.dumps(design, ensure_ascii=False))
    terms = design["worldTerms"]
    heroes = [dict(seat=s, character=name, basis=b, skin=None) for s, (name, b, _) in SEATS.items()]
    table.step("CREATE", starter="p1", heroes=heroes, **design)
    assert table.view["company"]["worldTerms"] == terms
    opening = table.view["world"]
    record(table, opening=opening, voice=bridge(table, "narrator"))
    table.step("ACCEPT")
    table.step("SHEET", **rebuke["WARLOCK"], spells=[rebuke["SPELL"], "spell:eldritch-blast"])
    table.seat("p2")
    table.step("SHEET", **bots["SHEET"], fightingStyle="DEFENSE")
    assert table.view["stats"]["ac"] == 19
    shared, private = [], {s: [] for s in SEATS}
    def state(s):
        return dict(world=design["premise"], identity=terms["portraits"][SEATS[s][1]], opening=opening,
                    public=shared[-8:], myQuestions=private[s][-2:])
    result = "OPEN_AT_LIMIT"
    for n in range(1, args.turns + 1):
        seat = list(SEATS)[(n - 1) % len(SEATS)]
        table.seat(seat)
        command, move, answer = spoken_turn(table, seat, state(seat))
        entries = private[seat] if move["kind"] == "QUESTION" else shared
        entries.append(dict(speaker=SEATS[seat][0], words=move["words"], reply=answer.get("reply"),
                            outcome=answer.get("development")))
        print(n, seat, move["kind"], answer.get("kind"), table.view["revision"], flush=True)
        if n == 6:
            live["verify_resume"](table, command)
            live["verify_resume"](table, table.step("CONTINUE"))
            assert table.view["company"]["worldTerms"] == terms
        if n >= 8 and n % 4 == 0 and table.view.get("canFinish"):
            choice = ending(table, {s: state(s) for s in SEATS})
            if choice != "CONTINUE":
                result = choice
                break
    table.restart()
    table.resume()
    rows, _ = stored(table.folder)
    assert [row[2:6] for row in rows] == table.events and len({row[1] for row in rows}) == 2
    entries = [json.loads(s) for s in (table.folder / "review.jsonl").read_text().splitlines()]
    last_vote = max((i for i, row in enumerate(entries) if "decisions" in row), default=-1)
    signers = [r["seat"] for r in entries[last_vote+1:] if r.get("confirmation") == "SIGN"] if result == "CLOSED" else []
    if result == "CLOSED":
        assert sorted(signers) == sorted(SEATS)
        assert entries[-1]["finaleVoice"]["parts"] > 0
        assert table.view["finale"]["stage"] == "CLOSED"
    corrected = sum(r.get("corrected", False) for r in entries)
    assert sum("move" in r for r in entries) == n
    stamps = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in [
        Path(__file__), HERE / "campaign-spoken-table.mjs", HERE / "campaign-spoken-rest.py",
        *sorted((table.home / "lib").glob("*.jar"))]}
    report = dict(result=result, turns=n, events=len(rows), transfers=table.handoffs,
                  reviewedMoves=n, corrected=corrected, exactLexicalMatches=n-corrected, sha256=stamps,
                  sessions=len({row[1] for row in rows}), model=table.env["AETHERION_AI_MODEL"],
                  restControls=sum("restNarration" in r for r in entries),
                  design="FROZEN" if args.design else "LOCAL_ARCHITECT",
                  retries=sum("retry" in r for r in entries), modelRequests=len(metrics(table.folder)),
                  publicAudio=sum(r.get(k, {}).get("parts", 0) for r in entries for k in ("voice", "finaleVoice")),
                  separateConfirmations=signers, reviewMode="SYNTHETIC_RESTORE_INTENDED_WORDS",
                  syntheticSpeech=True, humanAcceptance=False, fictionReview="REQUIRED")
    (table.folder / "proof.json").write_text(json.dumps(report, indent=2))
    print(json.dumps({k: v for k, v in report.items() if k != "sha256"}))


def main():
    if not __debug__:
        raise SystemExit("Assertions required.")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("dist", type=Path)
    ap.add_argument("output", type=Path)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--premise")
    mode.add_argument("--design", type=Path)
    ap.add_argument("--turns", type=int, default=16, choices=range(8, 33))
    args = ap.parse_args()
    if not __debug__:
        raise RuntimeError("Enable Python assertions for verification")
    env = {k: os.environ[k] for k in ("PATH", "HOME", "JAVA_HOME")}
    env.update(AETHERION_AI_MODEL=os.getenv("AETHERION_AI_MODEL", "qwen4-local"),
               AETHERION_AI_PORT=str(int(os.getenv("AETHERION_AI_PORT", "8080"))),
               AETHERION_SPEECH_PORT=str(int(os.getenv("AETHERION_SPEECH_PORT", "18388"))),
               AETHERION_WORLD_SOURCES=os.getenv("AETHERION_WORLD_SOURCES", "off"),
               AETHERION_RECALL=os.getenv("AETHERION_RECALL", "0"),
               TABLE_BOTS_STREAM="1", AETHERION_STORY_METRICS="1", LANG="C.UTF-8", LC_ALL="C.UTF-8")
    assert all(1024 <= int(env[k]) <= 65535 for k in ("AETHERION_AI_PORT", "AETHERION_SPEECH_PORT"))
    args.output.mkdir(mode=0o700)
    table = bots["Table"](args.dist.resolve(), args.output.resolve(), env, SimpleNamespace(calls=[]), stream_timeout_seconds=270)
    table.handoffs = 0
    try:
        play(table, args)
    finally:
        table.restart()


if __name__ == "__main__":
    main()
