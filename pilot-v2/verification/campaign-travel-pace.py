#!/usr/bin/env python3
"""python3 -B verification/campaign-travel-pace.py DIST NEW_OUTPUT [--stream]

ADR-0159 packaged CLI proof; scripted provider, two synthetic heroes and places.
Default: each command uses a fresh JVM. --stream reuses the established framed
transport, restarting at each persisted proposal and consent receipt. No player
data, DB writes, dice control, live-model, browser or human acceptance. Retain output.
Fixed duration examples are assertions, not a second travel-time implementation.
"""
import argparse
import hashlib
import json
import os
import runpy
import threading
from http.server import HTTPServer
from pathlib import Path

tides = runpy.run_path(str(Path(__file__).with_name("campaign-tides.py")))
Tides, stored, Provider = (tides[k] for k in ("Tides", "stored", "Provider"))
original_respond = tides["respond"]


def respond(role, context, schema=None):
    if role == "ACTIVITY":
        words = context["current"]
        returning = not words.startswith("Идём на рыночную набережную")
        pace = "SLOW" if "медленно" in words else "FAST" if "быстро" in words else "NORMAL"
        kind = ("RETURN" if returning else "WALK") + ("" if pace == "NORMAL" else "_" + pace)
        assert kind in context["activities"], ("MISSING_PACE_CAPABILITY", kind)
        paths = context["paths"] if returning else {}
        if returning:
            assert len(paths) == 1, "ONE_KNOWN_ROUTE"
        return dict(kind=kind, reply=next(iter(paths)) if returning else "")
    if role == "ARCHITECT" and context.get("placeReturn"):
        # The original Tides full campaign returns after a rest. This bounded
        # scenario deliberately returns earlier, without inventing elapsed time.
        assert type(context["elapsedMinutes"]) is int and context["elapsedMinutes"] >= 0
        return dict(witness="NONE", change="", opportunity="")
    return original_respond(role, context, schema)


Provider.do_POST.__globals__["respond"] = respond


class StreamPace(Tides):
    def __init__(self, home, folder, env, model):
        super().__init__(home, folder, env, model)
        table = runpy.run_path(str(Path(__file__).with_name("campaign-table-bots.py")))["Table"]
        self.transport = table(home, folder, env, model)

    def call(self, payload, expected=200):
        return self.transport.call(payload, expected)

    def resume(self, replay=None):
        # Reopen every actual proposal/vote in a new JVM, then read and replay
        # without additional provider calls or state changes.
        if replay is not None:
            self.transport.restart()
        super().resume(replay)

    def finish_transport(self):
        self.transport.restart()
        self.metrics = [line for path in sorted(self.folder.glob("jvm-stream-*.stderr"))
                        for line in path.read_text().splitlines() if line.startswith("STORY_METRICS ")]


def clock(p):
    state = stored(p.folder)[1]
    journey = state.get("journey") or {}
    if journey:
        assert "secondsCarry" in journey, "PERSISTED_SECONDS_CARRY_REQUIRED_EVEN_ZERO"
    return state["minute"], journey["secondsCarry"] if journey else 0, journey.get("current", "place:opening")


def setup(p):
    p.step("CREATE", starter="p1", heroes=[
        dict(seat="p1", character="Ари", basis="BARD", skin=None),
        dict(seat="p2", character="Бран", basis="WIZARD", skin=None)], premise=tides["PREMISE"])
    p.resume(p.step("ACCEPT"))
    for seat, spell, skills in [("p1", tides["WORD"], ["PERCEPTION", "PERSUASION", "INSIGHT"]),
                                ("p2", tides["BOLT"], ["ARCANA", "HISTORY"])]:
        p.uncover(seat)
        p.resume(p.step("SHEET", **tides["SHEET"], classSkills=skills, spells=[spell],
                        **({"preparedCureWounds": True} if seat == "p1" else {"backgroundGold": True})))


def reject_fields(p, variants):
    before, calls = stored(p.folder), list(p.model.calls)
    for verb in ("CONFIRM", "CANCEL"):
        for fields in variants:
            p.call(p.command(verb, **fields), 400)
            assert stored(p.folder) == before and p.model.calls == calls
    p.resume()


def leg(p, words, pace, duration, target, elapsed, carry, cancel=False):
    p.uncover("p2")
    before = clock(p)
    old_state = stored(p.folder)[1]
    calls = list(p.model.calls)
    speech = p.say(words)
    road = dict(p.view["activity"])
    assert (road["kind"], road["pace"], road["feet"], road["minutes"], road["seconds"]) == (
        "WALK", pace, 900, *duration), road
    assert road["to"] == target and road["starter"] == "p2"
    persisted = stored(p.folder)[1]["journey"]
    assert persisted["walk"]["pace"] == pace, "PERSISTED_PACE_REQUIRED_INCLUDING_NORMAL"
    assert "secondsCarry" in persisted, "PERSISTED_SECONDS_CARRY_REQUIRED_EVEN_ZERO"
    assert clock(p) == before, "PROPOSAL_CHARGED_TIME_OR_MOVED"
    p.resume(speech)
    reject_fields(p, (dict(pace="NORMAL"), dict(seconds=0), dict(destination="place:opening")))
    vote = p.step("CONFIRM")
    p.resume(vote)
    assert clock(p) == before, "FIRST_VOTE_CHARGED_TIME_OR_MOVED"
    p.uncover("p1")
    assert p.view["activity"] == road, "SECOND_SEAT_CHANGED_ROUTE_OR_PACE"
    assert stored(p.folder)[1]["journey"]["walk"]["agreed"] == ["p2"]
    p.resume()
    reject_fields(p, (dict(pace="FAST" if pace == "SLOW" else "SLOW"),))
    final = p.lost_response("CANCEL" if cancel else "CONFIRM")
    p.uncover("p2")
    after = stored(p.folder)[1]
    assert after["journey"]["walk"] is None
    if cancel:
        assert clock(p) == before, "REFUSAL_CHARGED_TIME_OR_MOVED"
        for field in ("actors", "residents"):
            assert after[field] == old_state[field], ("REFUSAL_CHANGED", field)
        assert after["base"]["story"] == old_state["base"]["story"]
        for field in ("paths", "away"):
            assert after["journey"][field] == old_state["journey"][field]
    else:
        assert clock(p)[:2] == (p.start_minute + elapsed, carry), clock(p)
        assert p.view["world"]["place"] == target
        assert p.view["minute"] == p.start_minute + elapsed
        with tides["shared"]["database"](p.folder) as db:
            positions = db.execute("SELECT object_key,place_key FROM campaign_hero_place_trail "
                                   "WHERE until_revision IS NULL ORDER BY object_key").fetchall()
        assert positions == [("hero:p1", clock(p)[2]), ("hero:p2", clock(p)[2])]
    p.resume()
    p.rows.append(dict(pace=pace, duration=dict(minutes=duration[0], seconds=duration[1]),
                       cancelled=cancel, before=before, after=clock(p), operation=final["operation"],
                       revision=p.view["revision"], calls=p.model.calls[len(calls):]))
    print("PASS", pace, "cancel" if cancel else target, clock(p), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=Path)
    parser.add_argument("new_output", type=Path)
    parser.add_argument("--stream", action="store_true")
    args = parser.parse_args()
    home, root = args.distribution.resolve(), args.new_output.resolve()
    assert (home / "bin/server-app").is_file(), "UNPACKED_DISTRIBUTION_REQUIRED"
    root.mkdir(mode=0o700, parents=True, exist_ok=False)
    model = HTTPServer(("127.0.0.1", 0), Provider)
    model.calls, model.place_memory, model.witness_reviews = [], [], []
    threading.Thread(target=model.serve_forever, daemon=True).start()
    env = dict(os.environ, AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-travel-pace",
               AETHERION_STORY_METRICS="1", AETHERION_RECALL="0")
    for name in ("AETHERION_AI_KEY_FILE", "AETHERION_JEV_CONFIG"):
        env.pop(name, None)
    env.pop("TABLE_BOTS_NO_RAW_DIAGNOSTICS", None)
    if args.stream:
        env["TABLE_BOTS_STREAM"] = "1"
    p = (StreamPace if args.stream else Tides)(home, root, env, model)
    p.rows, p.metrics = [], []
    result = dict(provider="SCRIPTED", scope="PACKAGED_JVM_STREAM" if args.stream else "PACKAGED_SERVER_CLI", status="RUNNING")
    try:
        setup(p)
        p.start_minute = clock(p)[0]
        leg(p, "Идём на рыночную набережную быстро.", "FAST", (2, 15), "Рыночная набережная", 2, 15)
        leg(p, "Возвращаемся на площадь медленно.", "SLOW", (4, 30), "Площадь", 6, 45)
        leg(p, "Возвращаемся на набережную быстро.", "FAST", (2, 15), "Рыночная набережная", 6, 45, cancel=True)
        leg(p, "Возвращаемся на набережную быстро.", "FAST", (2, 15), "Рыночная набережная", 9, 0)
        leg(p, "Возвращаемся на площадь обычным темпом.", "NORMAL", (3, 0), "Площадь", 12, 0)
        with tides["shared"]["database"](p.folder) as db:
            routes = db.execute("SELECT from_key,to_key,feet FROM campaign_route_trail").fetchall()
        assert len(routes) == 1 and routes[0][0] == "place:opening" and routes[0][2] == 900
        assert model.calls.count("ARCHITECT") == 5, model.calls
        if args.stream:
            p.finish_transport()
            assert p.transport.process_count >= 15
        assert len(p.metrics) == len(model.calls)
        result.update(status="PASS", routes=routes)
    except BaseException as error:
        result.update(status="INTERRUPTED" if isinstance(error, KeyboardInterrupt) else "FAIL",
                      error=type(error).__name__, detail=str(error))
        raise
    finally:
        if args.stream:
            p.finish_transport()
            result["processes"] = p.transport.process_count
        result.update(steps=p.rows, roles=model.calls, metrics=p.metrics,
                      jars={path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted((home / "lib").glob("*.jar"))},
                      acceptance="Scripted packaged CLI only; live model, browser, phone and human acceptance unproven.")
        (root / "travel-pace.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
        model.shutdown()
        model.server_close()


if __name__ == "__main__":
    main()
