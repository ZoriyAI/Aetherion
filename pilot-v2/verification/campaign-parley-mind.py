#!/usr/bin/env python3
"""ADR-0091 SCRIPTED proof: python3 -B campaign-parley-mind.py DIST NEW_OUTPUT.

Creates Russian synthetic worlds and a level-2 Fighter through packaged commands.
Keeps a real failed hostile Influence at campaign/campaign.sqlite, then resolves
use:true/false on SQLite backup copies. Natural successes are retained separately;
at most eight fresh campaigns are attempted. No SQL edits, forced dice or deletion.
Packaged JVM stream/SQLite evidence only: no live AI, browser, phone or human acceptance.
JAVA_HOME must select the packaged JVM; Python assertions must be enabled.
"""
import argparse
import copy
import hashlib
import json
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

support = runpy.run_path(str(Path(__file__).with_name("parley-mind-support.py")))
wind, growth, stored, write, Provider, TEXT, DUEL_WORDS, PEACE_WORDS, AGREEMENT, REFUSAL = (
    support[key] for key in ("wind", "growth", "stored", "write", "Provider", "TEXT", "DUEL_WORDS", "PEACE_WORDS", "AGREEMENT", "REFUSAL"))
state, hidden, decisions, history = (support[key] for key in ("state", "hidden", "decisions", "history"))
prepare_parley, natural_success, reject_pending, resolved_roll, environment, expected_actors = (
    support[key] for key in ("prepare_parley", "natural_success", "reject_pending", "resolved_roll", "environment", "expected_actors"))


def advance(p):
    for i, (words, reply, development) in enumerate(TEXT["scenes"]):
        p.model.outcome = reply, development
        growth["scene"](p, words)
        if i == 0:
            p.step("GROWTH", decision="REVIEW")
            growth["growth"](p, "WAIT")
    p.checkpoint(p.step("GROWTH", decision="REVIEW"))
    growth["growth"](p, "CHOOSE")
    p.checkpoint(p.step("CONTINUE"))
    award = growth["choose"](p, 0)
    growth["growth"](p, "EARNED", 2)
    wind["resource"](p, 2)
    return award


def pending(p):
    before, calls = prepare_parley(p)
    confirmed = p.step("CONFIRM")
    assert p.model.calls == calls + ["TACTIC", "TACTIC", "TACTIC"], "Expected one assessment and one pair of saved voice alternatives"
    after = copy.deepcopy(state(p))
    command = decisions(after)[-1]
    assert command["order"] == "INFLUENCE" and command["influence"]["attitude"] == "HOSTILE", "Missing hostile Influence journal command"
    dice = [face["result"] for face in command["rolls"]]
    assert [face["sides"] for face in command["rolls"]] == [20, 20], "Hostile Influence must roll two disadvantage d20"
    assert all(type(face) is int and 1 <= face <= 20 for face in dice), "Invalid real Influence faces"
    assert len(decisions(after)) == len(decisions(before)) + 1, "Influence duplicated the battle command"
    expected = copy.deepcopy(before["actors"])
    action = next(r for r in expected["p1"]["resources"] if r["pool"] == "ACTION")
    action["left"] -= 1
    assert after["actors"] == expected, "Influence changed HP, bonus action, reaction or Second Wind beyond its one action"
    mind = p.view.get("parleyMind")
    if mind is None:
        return natural_success(p, confirmed, dice)
    assert set(mind) == {"roll", "dice", "total", "dc", "skill", "person", "words", "ceasefire"}, "Unexpected parleyMind public fields"
    assert mind == dict(roll=min(dice), dice=dice, total=min(dice) - 1, dc=15, skill="PERSUASION",
                        person="Дарина", words=PEACE_WORDS, ceasefire=True), "Failed Influence context/roll changed"
    assert all(p.view.get(key) is None for key in ("battle", "parley", "pending", "plan", "answer")), "Pending mind exposes a result or another action"
    assert after["base"]["story"] == before["base"]["story"], "Influence was narrated before the player's decision"
    assert after["parleys"]["attempts"] == (before.get("parleys") or {}).get("attempts", []), "Pending Influence already recorded a final attempt"
    private = json.dumps(after.get("parleyMind"), ensure_ascii=False)
    assert AGREEMENT in private and REFUSAL in private, "Pending save does not retain both prepared replies"
    hidden(p, AGREEMENT, REFUSAL)
    p.checkpoint(confirmed)
    continued = p.step("CONTINUE")
    p.checkpoint(continued)
    assert p.view["parleyMind"] == mind and p.model.calls == calls + ["TACTIC", "TACTIC", "TACTIC"], "Pending recovery rerolled or called the provider"
    hidden(p, AGREEMENT, REFUSAL)
    return copy.deepcopy(mind), dict(dice=dice, total=mind["total"], outcome="PENDING_FAILURE")


def check_repeat(p):
    """A failed request stays blocked after the turn changes and after restarting the packaged process."""
    p.step("BATTLE", order="END_TURN")
    p.step("NPC_STEP")
    assert p.view["battle"]["next"] == "p1" and p.view["battle"]["canAct"]
    proof = blocked_request(p, PEACE_WORDS)
    proof["dictatedRepeat"] = blocked_request(p, support["DICTATED_REPEAT"])
    return proof


def blocked_request(p, words):
    p.say(words)
    assert p.view["parley"]["words"] == words
    before, calls = copy.deepcopy(state(p)), list(p.model.calls)
    blocked = p.step("CONFIRM")
    assert p.model.calls == calls, "An exact repeat made a new assessment or voice request"
    assert p.view["answer"]["kind"] == "ASK" and p.view["battle"]["canAct"]
    notice = copy.deepcopy(p.view["answer"])
    assert all(part in notice["reply"] for part in ("другой подход", "24 часа", "Действие сохранено"))
    assert not p.view.get("parley") and not p.view.get("parleyMind")
    p.checkpoint(blocked)
    p.resume(blocked)
    after = state(p)
    assert p.model.calls == calls, "Replay called the provider"
    assert p.view.get("answer") == notice, "Repeat guidance changed after a fresh JVM"
    for key in ("actors", "battle", "minute"):
        assert before[key] == after[key], f"Blocked argument changed {key}"
    assert after["parleys"]["attempts"] == before["parleys"]["attempts"]
    return dict(confirmModelCalls=0, sameBattle=True, sameAttempts=True, replayAfterNewJvm=True)


def resolve(p, use, mind):
    before, calls = reject_pending(p, use)
    chosen = p.step("TACTICAL_MIND", use=use)
    after, result = copy.deepcopy(state(p)), p.view.get("parleyMindResult")
    assert p.view.get("parleyMind") is None and after.get("parleyMind") is None, "Decision did not close parleyMind"
    assert p.model.calls == calls, "Choosing Tactical Mind recalled the model"
    total, spent = resolved_roll(before, after, result, use, mind)
    expected = expected_actors(before, spent)
    assert after["actors"] == expected and after["minute"] == before["minute"], "Choice changed HP, action/bonus/reaction or time"
    assert len(after["base"]["story"]["history"]) == len(before["base"]["story"]["history"]) + 1, "Final Influence must record one narration"
    attempts, old_attempts = after["parleys"]["attempts"], before["parleys"]["attempts"]
    assert attempts[:-1] == old_attempts and len(attempts) == len(old_attempts) + 1, "Final Influence attempt duplicated/missing"
    assert attempts[-1]["total"] == total and attempts[-1]["agreed"] is (total >= mind["dc"]), "Saved attempt disagrees with the original test plus d10"
    success = total >= mind["dc"]
    assert (AGREEMENT if success else REFUSAL) in p.view["answer"]["reply"], "Selected reply absent after decision"
    hidden(p, REFUSAL if success else AGREEMENT)
    assert p.view["battle"]["ended"] is success, "Peace did not follow the final Influence outcome"
    assert success or not p.view["battle"]["canAct"], "Refusal restored an already spent action"
    p.checkpoint(chosen)
    conflicting = dict(chosen, input=dict(use=not use))
    p.call(conflicting, 409)
    p.resume(chosen)
    saved_result = copy.deepcopy(p.view.get("parleyMindResult"))
    p.checkpoint(p.step("CONTINUE"))
    assert p.view.get("parleyMindResult") == saved_result and p.model.calls == calls, "CONTINUE/restart lost or rerolled the personal result"
    p.reject("TACTICAL_MIND", use=use)
    assert state(p)["actors"] == after["actors"] and state(p)["parleys"] == after["parleys"], "Retry duplicated the attempt or spend"
    hidden(p, REFUSAL if success else AGREEMENT)
    repeat_proof = check_repeat(p) if not use else None
    return dict(use=use, original=mind, result=saved_result, success=success, spent=spent, repeatProof=repeat_proof,
                revisions=history(p), replayAfterNewJvm=True, continuePreservedDecision=True)


def scenario(home, root, env, model):
    candidates, found = [], None
    (root / "candidates").mkdir(mode=0o700)
    for number in range(1, 9):
        model.public, model.review_windows, model.reviews = [], [], 0
        p = growth["setup"](home, root / "candidates" / f"attempt-{number:02d}", env, model, ("FIGHTER",),
                            names=TEXT["names"], premise=TEXT["premise"])
        try:
            award = advance(p)
            mind, outcome = pending(p)
            candidates.append(dict(folder=str(p.folder), award=award, **outcome))
            write(root / "candidates.json", candidates)
            if mind is not None:
                found = wind["clone"](p, root / "campaign")
                break
        finally:
            write(p.folder / "views.json", p.views)
            p.restart()
    assert found is not None, "Eight fresh campaigns naturally succeeded; no pending failed Influence snapshot was obtained (no dice were changed)"
    pending_state = stored(found.folder)
    write(found.folder / "pending-response.json", found.response)
    write(found.folder / "pending-proof.json", dict(mind=mind, revisions=history(found), provider="SCRIPTED", playerController="SCRIPTED"))
    results = []
    for use in (False, True):
        branch = wind["clone"](found, root / ("use-true" if use else "use-false"))
        try:
            results.append(resolve(branch, use, mind))
        finally:
            write(branch.folder / "views.json", branch.views)
            branch.restart()
    assert stored(found.folder) == pending_state, "Branch resolution modified the retained pending campaign"
    model.active = found
    return dict(pendingCampaign=str(found.folder / "campaign.sqlite"), candidates=candidates, branches=results,
                pendingSourcePreserved=True, hiddenAlternativesNeverProjected=True,
                observedSuccessCharge=any(row["spent"] for row in results))


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda value: Path(value).resolve())
    parser.add_argument("new_output", type=lambda value: Path(value).resolve())
    args = parser.parse_args()
    if not __debug__:
        parser.error("Assertions must be enabled; run python3 -B, without -O")
    home, root = args.dist, args.new_output
    for path in (home / "bin/server-app", home / "data/catalog-v2.sqlite"):
        if not path.is_file():
            parser.error("Required unpacked distribution file is missing: " + str(path))
    return home, root


def main():
    home, root = arguments()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED", scope="PACKAGED_JVM_STREAM_SQLITE",
                  distribution=str(home), maximumFreshCampaigns=8,
                  jars={path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted((home / "lib").glob("*.jar"))},
                  limitation="No live AI, browser, physical phone or human acceptance; success-charge coverage depends on actual random faces")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.text, model.calls, model.failures = TEXT, [], []
        model.resting, model.checking, model.dueling = False, False, False
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = environment(model.server_port)
        try:
            report["campaign"] = scenario(home, root, env, model)
            assert not model.failures, "Provider failures: " + repr(model.failures)
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["error"] = "FAIL", type(error).__name__ + ": " + str(error)
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            print(report["error"], file=sys.stderr, flush=True)
            raise
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            report["modelCalls"], report["providerFailures"] = model.calls, model.failures
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
