#!/usr/bin/env python3
"""ADR-0092 SCRIPTED proof: python3 -B campaign-action-surge.py DIST NEW_DIR [--en].

Uses a packaged JVM, a synthetic provider and real campaign growth to Fighter 2.
Retains campaign/campaign.sqlite BEFORE activation, after a normal DODGE was paid.
Independent SQLite backup branches exercise use, expiry and activation before the
normal action. No SQL state edits, forced dice, file deletion, live AI, browser,
physical phone or human acceptance. Python assertions must be enabled.
--en creates an independent English campaign with English names and authored prose.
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

s = runpy.run_path(str(Path(__file__).with_name("surge-support.py")))
wind, growth, stored, write, TEXT, Provider = (s[key] for key in ("wind", "growth", "stored", "write", "TEXT", "Provider"))


def retained(p):
    write(p.folder / "views.json", p.views)
    p.restart()


def branch(p, root, name, use):
    p = wind["clone"](p, root / name)
    try:
        s["activate"](p)
        if use:
            assert "DASH" in p.view["battle"]["legal"], "DASH unavailable after normal DODGE plus Action Surge"
            command, before, after = s["battle"](p, "DASH")
            s["no_side_costs"](before, after)
            assert s["pool"](after["actors"]["p1"], "ACTION") == 0, "Extra action restored or spent a nonexistent normal action"
            assert after["actors"]["p1"]["movementLeft"] > before["actors"]["p1"]["movementLeft"], "Extra Dash did not grant movement"
            assert "surgeAction" not in p.view["battle"] and not p.view["battle"]["canAct"], "Spent surge action remains available"
            p.checkpoint(command)
            p.reject("BATTLE", order="DASH")
            p.reject("BATTLE", order="DODGE")
            p.reject("BATTLE", order="ACTION_SURGE")
        end, before, after = s["battle"](p, "END_TURN")
        assert p.view["battle"]["next"] == "npc" and "surgeAction" not in p.view["battle"], "Explicit END_TURN failed to expire surge action"
        s["no_side_costs"](before, after)
        s["stock"](p, 0)
        p.checkpoint(end)
        # A new own turn restores ACTION but must not restore feature uses/extra action.
        p.step("NPC_STEP")
        assert p.view["battle"]["next"] == "p1" and "surgeAction" not in p.view["battle"]
        s["stock"](p, 0)
        p.reject("BATTLE", order="ACTION_SURGE")
        s["battle"](p, "END_TURN")
        rest = s["finish_and_rest"](p)
        return dict(useExtraAction=use, explicitEndTurn=True, replayAfterNewJvm=True,
                    nextTurnNoExtraAction=True, noBonusReactionOrHealing=True,
                    reconstructedRevisions=s["history"](p), **rest)
    finally:
        retained(p)


def before_normal(p, root):
    p = wind["clone"](p, root / "activate-before-normal")
    try:
        assert s["pool"](s["state"](p)["actors"]["p1"], "ACTION") == 1
        s["activate"](p)
        command, before, after = s["battle"](p, "DASH")
        s["no_side_costs"](before, after)
        assert s["pool"](after["actors"]["p1"], "ACTION") == 1, "First eligible action failed to consume surge before normal ACTION"
        assert "surgeAction" not in p.view["battle"] and p.view["battle"]["canAct"]
        p.checkpoint(command)
        command, before, after = s["battle"](p, "DODGE")
        s["no_side_costs"](before, after)
        assert s["pool"](after["actors"]["p1"], "ACTION") == 0 and not p.view["battle"]["canAct"]
        p.checkpoint(command)
        p.reject("BATTLE", order="DASH")
        s["battle"](p, "END_TURN")
        return dict(surgeConsumedBeforeNormal=True, reconstructedRevisions=s["history"](p))
    finally:
        retained(p)


def scenario(home, root, env, model):
    text = model.text
    p = growth["setup"](home, root / "preparation", env, model, ("FIGHTER",), names=text["names"], premise=text["premise"])
    award = s["advance"](p)
    s["enter_duel"](p)
    before_action = wind["clone"](p, root / "before-normal")
    retained(before_action)
    model.active = p
    command, before, after = s["battle"](p, "DODGE")
    s["no_side_costs"](before, after)
    assert s["pool"](after["actors"]["p1"], "ACTION") == 0
    p.checkpoint(command)
    source = wind["clone"](p, root / "campaign")
    retained(p)
    model.active = source
    write(source.folder / "pending-response.json", source.response)
    source_state = stored(source.folder)
    write(source.folder / "pending-proof.json", dict(provider="SCRIPTED", playerController="SCRIPTED",
          locale=model.locale, stage="BEFORE_ACTION_SURGE_AFTER_NORMAL_DODGE", award=award, reconstructedRevisions=s["history"](source)))
    # Keep the prepared seed even when an old distribution cannot project the feature.
    s["stock"](source, 1)
    assert "ACTION_SURGE" in source.view["battle"]["legal"], "ADR-0092 missing ACTION_SURGE after ordinary action was spent"
    assert "surgeAction" not in source.view["battle"]
    results = [branch(source, root, "use-extra", True), branch(source, root, "expire-extra", False)]
    first = before_normal(before_action, root)
    assert stored(source.folder) == source_state, "Branch tests changed the retained pre-activation campaign"
    model.active = source
    return dict(pendingCampaign=str(source.folder / "campaign.sqlite"), pendingSourcePreserved=True,
                branches=results, activationBeforeNormal=first)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda value: Path(value).resolve())
    parser.add_argument("new_output", type=lambda value: Path(value).resolve())
    parser.add_argument("--en", action="store_true", help="Create an independent English campaign and seed")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Assertions must be enabled; use python3 -B without -O")
    home, root = args.dist, args.new_output
    for path in (home / "bin/server-app", home / "data/catalog-v2.sqlite"):
        if not path.is_file():
            parser.error("Missing required distribution file: " + str(path))
    root.mkdir(mode=0o700, exist_ok=False)
    locale = "EN" if args.en else "RU"
    report = dict(status="IN_PROGRESS", locale=locale, provider="SCRIPTED", playerController="SCRIPTED", scope="PACKAGED_JVM_STREAM_SQLITE",
                  distribution=str(home), jars={path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted((home / "lib").glob("*.jar"))},
                  limitation="No live AI, browser, physical phone, long-rest or human acceptance; no RNG instrumentation")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.locale = locale
        model.text, model.duel_words = s["campaign_text"](locale)
        model.calls, model.failures = [], []
        model.public, model.review_windows, model.reviews = [], [], 0
        model.resting, model.checking, model.dueling, model.finish = False, False, False, False
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = s["support"]["environment"](model.server_port)
        env["AETHERION_AI_MODEL"] = "scripted-action-surge"
        try:
            report["campaign"] = scenario(home, root, env, model)
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report["status"], report["error"] = "FAIL", type(error).__name__ + ": " + str(error)
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            if hasattr(model, "active"):
                retained(model.active)
            report["modelCalls"], report["providerFailures"] = model.calls, model.failures
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
