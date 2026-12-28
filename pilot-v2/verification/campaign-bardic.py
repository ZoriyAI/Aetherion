#!/usr/bin/env python3
"""Packaged Bardic Inspiration proof. Usage: python3 -B campaign-bardic.py DIST NEW_OUTPUT [--en].

Two scripted players, a scripted provider, genuine dice, packaged JVM and SQLite.
The retained campaign is paused at the recipient's failed check. Separate SQLite
backups exercise both decisions and restart/replay. No database edits or forced dice.
"""
import argparse
import copy
import hashlib
import json
import runpy
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

kit = runpy.run_path(str(Path(__file__).with_name("campaign-second-wind.py")))
growth, stored = kit["growth"], kit["stored"]
write, clone = growth["write"], kit["clone"]
Provider, SCENES = kit["Provider"], kit["SCENES"]
environment = runpy.run_path(str(Path(__file__).with_name("parley-mind-support.py")))["environment"]


def snapshot(p):
    return stored(p.folder)[1]


def retain(p):
    write(p.folder / "views.json", p.views)
    p.restart()


def scenario(home, root, env, model):
    p = growth["setup"](home, root / "campaign", env, model, ("BARD", "ROGUE"),
                        names=model.text["names"], premise=model.text["premise"])
    try:
        assert p.view["seat"] == "p1"
        assert p.view["canBardicTargets"] == [dict(id="p2", name=model.text["names"][1])]
        pool = next(r for r in p.view["runtime"]["resources"] if r["pool"] == "BARDIC_INSPIRATION")
        before, calls = copy.deepcopy(snapshot(p)), list(model.calls)
        for fields in ({}, dict(target="p1", perceivableAndWithin60Feet=True),
                       dict(target="p2", perceivableAndWithin60Feet=False),
                       dict(target="p2", perceivableAndWithin60Feet=1),
                       dict(target="p2", perceivableAndWithin60Feet=True, sides=6)):
            p.reject("BARDIC_INSPIRATION", **fields)
        grant = p.step("BARDIC_INSPIRATION", target="p2", perceivableAndWithin60Feet=True)
        after = snapshot(p)
        die = after["bardicDice"]["p2"]
        assert die == dict(source="p1", sides=6, expiresAt=before["minute"] * 60 + 3600), die
        assert p.view["bardicGrant"] == dict(target="p2", sides=6, expiresAt=die["expiresAt"])
        assert next(r for r in p.view["runtime"]["resources"] if r["pool"] == "BARDIC_INSPIRATION") == dict(pool="BARDIC_INSPIRATION", left=pool["left"] - 1, maximum=pool["maximum"])
        assert after["actors"]["p2"] == before["actors"]["p2"]
        assert after["minute"] == before["minute"] and model.calls == calls
        p.checkpoint(grant)
        p.reject("BARDIC_DECISION", use=True)
        p.step("PASS", next="p2")
        assert p.view == dict(phase="HANDOFF", seat="p2", revision=p.view["revision"])
        p.resume()
        p.reject("BARDIC_DECISION", use=True)
        p.step("REVEAL")
        assert p.view["seat"] == "p2" and p.view["bardicDie"] == dict(sides=6, expiresAt=die["expiresAt"])
        assert "bardicGrant" not in p.view and "canBardicTargets" not in p.view
        # DC 30 is an ordinary scripted check plan. The actual d20 is rolled by the JVM.
        model.checking = True
        try:
            p.say(model.text["words"])
        finally:
            model.checking = False
        assert p.view["plan"]["dc"] == 30
        before_roll, calls = copy.deepcopy(snapshot(p)), list(model.calls)
        rolled = p.step("ROLL")
        offer = p.view["bardicOffer"]
        assert offer["sides"] == 6 and offer["dice"] == [offer["roll"]]
        assert 1 <= offer["roll"] <= 20 and offer["total"] < 30
        assert snapshot(p)["base"]["story"] == before_roll["base"]["story"]
        assert model.calls == calls
        p.checkpoint(rolled)
        p.resume(rolled)
        assert p.view["bardicOffer"] == offer
        for fields in ({}, dict(use=1), dict(use="true"), dict(use=True, face=6)):
            p.reject("BARDIC_DECISION", **fields)
        p.reject("PASS", next="p1")
        pending = stored(p.folder)
        write(root / "pending-proof.json", dict(offer=offer, provider="SCRIPTED", playerController="SCRIPTED"))
        branches = []
        for use in (False, True):
            branch = clone(p, root / ("use" if use else "decline"))
            try:
                state, calls = copy.deepcopy(snapshot(branch)), list(model.calls)
                command = branch.step("BARDIC_DECISION", use=use)
                result = branch.view["lastRoll"]
                actual = snapshot(branch)
                assert result["roll"] == offer["roll"] and result["dice"][:len(offer["dice"])] == offer["dice"]
                assert actual["actors"] == state["actors"] and actual["minute"] == state["minute"]
                assert model.calls == calls
                if use:
                    face = branch.view["bardicResult"]["face"]
                    assert 1 <= face <= 6 and result["dice"] == offer["dice"] + [face]
                    assert result["total"] == offer["total"] + face
                    assert result["success"] == (result["total"] >= 30)
                    assert "p2" not in actual["bardicDice"]
                else:
                    assert result["dice"] == offer["dice"] and result["total"] == offer["total"] and not result["success"]
                    assert actual["bardicDice"] == state["bardicDice"]
                branch.checkpoint(command)
                branch.call(dict(command, input=dict(use=not use)), 409)
                branch.resume(command)
                branch.reject("BARDIC_DECISION", use=use)
                branches.append(dict(use=use, result=result, restartAndReplay=True))
            finally:
                retain(branch)
        assert stored(p.folder) == pending
        return dict(pendingCampaign=str(p.folder / "campaign.sqlite"), grant=grant["input"], offer=offer,
                    handoffPrivate=True, sourcePreserved=True, branches=branches)
    finally:
        retain(p)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda p: Path(p).resolve())
    parser.add_argument("new_output", type=lambda p: Path(p).resolve())
    parser.add_argument("--en", action="store_true")
    args = parser.parse_args()
    assert __debug__ and (args.dist / "bin/server-app").is_file() and (args.dist / "data/catalog-v2.sqlite").is_file()
    args.new_output.mkdir(mode=0o700, exist_ok=False)
    locale = "EN" if args.en else "RU"
    report = dict(status="IN_PROGRESS", locale=locale, provider="SCRIPTED", playerController="SCRIPTED",
                  distribution=str(args.dist), scope="PACKAGED_JVM_STREAM_SQLITE",
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((args.dist / "lib").glob("*.jar"))})
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.text, model.calls, model.failures, model.checking = SCENES[locale], [], [], False
        model.resting = False
        model.public, model.review_windows, model.reviews = [], [], 0
        threading.Thread(target=model.serve_forever, daemon=True).start()
        try:
            report["campaign"] = scenario(args.dist, args.new_output, environment(model.server_port), model)
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report.update(status="FAIL", error=type(error).__name__ + ": " + str(error))
            (args.new_output / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            report.update(modelCalls=model.calls, providerFailures=model.failures)
            write(args.new_output / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
