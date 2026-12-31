"""Run from pilot-v2. Two evenings with a real packaged JVM and scripted players / GM.
Pass an extracted server directory and a fresh output directory.
"""
from pathlib import Path
import runpy

battle = runpy.run_path(str(Path("verification/campaign-three-battle.py").resolve()))
reveal, replay, state = (battle[k] for k in ("reveal", "replay", "state"))


def help_then_strike(p, report):
    # Let the scripted opponent hold position. All initiatives and dice belong to the engine.
    p.model.retreats = 1
    pending = None
    for _ in range(20):
        reveal(p, report)
        b = p.view["battle"]
        assert not b["ended"] and not b["reaction"], b["next"]
        if b["next"] == "npc":
            p.step("NPC_STEP")
            continue
        seat = b["acting"]
        assert seat == p.view["seat"]
        legal = b["legal"]
        help_order = next((s for s in legal if s.startswith("HELP_ATTACK:")), None)
        if not pending and help_order:
            cmd = p.step("BATTLE", order=help_order)
            target = help_order.split(":", 1)[1]
            pending = {"helper": seat, "target": target}
            assert state(p)["party"]["decisions"][-1]["rolls"] == []
            replay(p, cmd)
            reveal(p, report)
            assert p.view["battle"]["attackHelp"] == [pending]
            cont = p.step("CONTINUE")
            replay(p, cont)
            reveal(p, report)
            assert p.view["battle"]["attackHelp"] == [pending]
            report.update(help=pending, persisted=True)
            continue
        if pending and seat != pending["helper"]:
            strike = "STRIKE:" + pending["target"]
            if strike in legal:
                assert b["attackHelp"] == [pending]
                cmd = p.step("BATTLE", order=strike)
                decision = state(p)["party"]["decisions"][-1]
                assert decision["owner"] == seat and decision["key"] == strike
                faces = [f["result"] for f in decision["rolls"] if f["sides"] == 20]
                assert len(faces) == 2 and all(1 <= n <= 20 for n in faces), decision
                replay(p, cmd)
                reveal(p, report)
                assert not p.view["battle"].get("attackHelp")
                report.update(ally=seat, attackDice=faces, consumed=True)
                return
        p.step("BATTLE", order="END_TURN")
    raise AssertionError("Unable to assist and use the benefit")


if __name__ == "__main__":
    # Reuse setup, restart, receipt checks, truce, free play and the final SQLite assertions.
    battle["main"].__globals__["exercise"] = help_then_strike
    battle["main"]()
