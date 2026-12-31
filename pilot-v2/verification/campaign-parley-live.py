#!/usr/bin/env python3
"""Compare a configured local model on one synthetic pre-Influence state.

Run campaign-parley-mind.py first. Use the same candidates/attempt-NN folder
for every run. Only an exact ceasefire suggestion is confirmed by this bot.
Technical replay and semantic agreement are independent observations.
"""
import argparse
import hashlib
import json
import os
import runpy
import time
from pathlib import Path
from types import SimpleNamespace

kit = runpy.run_path(str(Path(__file__).with_name("campaign-personal-choice.py")))
fixture = runpy.run_path(str(Path(__file__).with_name("parley-mind-support.py")))


def run(home, source, output, words=fixture["PEACE_WORDS"], expect_peace=True):
    env = {k: os.environ[k] for k in ("PATH", "HOME", "JAVA_HOME", "AETHERION_AI_MODEL",
                                     "AETHERION_AI_PORT", "AETHERION_AI_KEY_FILE") if k in os.environ}
    assert env["AETHERION_AI_MODEL"].strip() and 0 < int(env["AETHERION_AI_PORT"]) < 65536
    env.update(TABLE_BOTS_STREAM="1", LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_RECALL="0", AETHERION_STORY_METRICS="1")
    output.mkdir(mode=0o700)
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    kit["copy_database"](source, output / "campaign.sqlite")
    initial = kit["stored"](output)[1]
    world = initial["base"]["story"]["world"]
    assert world["person"] == fixture["TEXT"]["architect"]["person"]
    assert initial["base"]["story"]["group"]["premise"] == fixture["TEXT"]["premise"]
    game = kit["Table"](home, output, env, SimpleNamespace(calls=[], failures=[]), stream_timeout_seconds=420)
    game.handoffs = 0
    proof = dict(model=env["AETHERION_AI_MODEL"], sourceSha=digest, playerController="SCRIPTED")
    calls = kit["metrics"]
    try:
        game.response = game.call({})
        assert game.view["battle"]["next"] == "p1" and game.view["battle"]["canAct"]
        start = time.monotonic()
        command = game.say(words)
        routed = time.monotonic()
        after = kit["stored"](output)[1]
        assert all(initial.get(key) == after.get(key) for key in ("actors", "minute", "battle", "party", "pack"))
        offer = game.view.get("parley")
        matched = offer == dict(kind="INFLUENCE", person=world["person"], words=words, ceasefire=True)
        assert calls(output) == ["TACTIC"]
        proof.update(unchangedBeforeConfirmation=True, proposedCeasefire=matched,
                     routeSeconds=round(routed - start, 2), routeCalls=calls(output))
        observed_peace = bool(offer and offer.get("ceasefire"))
        proof.update(expectedCeasefire=expect_peace, matchedExpectation=matched if expect_peace else not observed_peace,
                     observedCeasefire=observed_peace,
                     offeredKind=offer.get("kind") if offer else None)
        if matched and expect_peace:
            command = game.step("CONFIRM")
            proof["clarification"] = (game.view.get("answer") or {}).get("kind") == "ASK"
            proof.update(confirmSeconds=round(time.monotonic() - routed, 2),
                         pendingMind=bool(game.view.get("parleyMind")), callsAfterConfirmation=calls(output))
        previous = calls(output)
        game.restart()
        game.resume(command)
        if matched and expect_peace and game.view.get("parleyMind"):
            command = game.step("TACTICAL_MIND", use=True)
            proof["boost"] = game.view["parleyMindResult"]
            game.restart()
            game.resume(command)
        assert previous == calls(output) and hashlib.sha256(source.read_bytes()).hexdigest() == digest
        proof.update(noExtraCalls=True, exactReceipt=True, verifiedHistory=kit["verify_deltas"](output, *kit["stored"](output)))
        (output / "result.json").write_text(json.dumps(proof, ensure_ascii=False, indent=2) + "\n")
        print(json.dumps(proof, ensure_ascii=False))
        return proof
    finally:
        game.restart()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=Path)
    parser.add_argument("synthetic_attempt", type=Path)
    parser.add_argument("new_output", type=Path)
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("--contrast", action="store_true",
                        help="Probe both requests and refusals on separate copies. Never confirm negative controls.")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Run without optimization so verification is enabled")
    home = args.distribution.resolve(strict=True)
    source = (args.synthetic_attempt / "before-parley.sqlite").resolve(strict=True)
    output = args.new_output.resolve()
    if not args.contrast:
        run(home, source, output)
    else:
        output.mkdir(mode=0o700)
        cases = [
            ("rescue", "Дарина, давай остановимся. Арка сейчас рухнет!", True),
            ("mercy", "Не бей меня, Дарина, давай мириться!", True),
            ("explicit", "Дарина, предлагаю перемирие. Остановим бой?", True),
            ("denial", "Дарина, я не предлагаю перемирия. Скажи, почему ты здесь?", False),
            ("continue", "Дарина, отойди от арки, но бой продолжается!", False),
        ]
        results = {name: run(home, source, output / name, words, expected) for name, words, expected in cases}
        assert len({r["sourceSha"] for r in results.values()}) == 1
        (output / "contrast.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
        if not all(r["matchedExpectation"] for r in results.values()):
            raise SystemExit("Ceasefire routing disagreed with a contrast case. See contrast.json.")
