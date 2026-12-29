#!/usr/bin/env python3
"""ADR-0119: python3 -B campaign-fighting-styles.py DIST NEW_OUTPUT.
Retained scripted campaigns, real packaged JVM stream, read-only SQLite, restart
and exact command replay. JAVA_HOME selects Java. Assertions must be enabled.
No Gradle, SQL edits, forced dice, deletion, live AI, browser or human acceptance.
Requires natural damage faces 1/2 for each grip, at most 32 independent fights
each. Exhaustion is INCONCLUSIVE (exit 2); every attempt remains on disk.
"""
import copy
import hashlib
import io
import json
import os
import runpy
import sys
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

growth = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))
bots, endings = growth["bots"], growth["endings"]
stored, write = growth["stored"], growth["write"]
verify = runpy.run_path(str(Path(__file__).with_name("campaign-player-agency.py")))["verify_deltas"]
STYLES = ("DEFENSE", "GREAT_WEAPON_FIGHTING")
INVALID = ("", "defense", "ARCHERY", None, 1, False, [], {})

class Provider(growth["Provider"]):
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        role = request["response_format"]["json_schema"]["name"]
        if role == "TACTIC" or (role == "ACTIVITY" and self.server.duel):
            self.server.calls.append(role)
            if role == "TACTIC":
                assert "END_TURN" in json.loads(request["messages"][1]["content"])["battle"]["legal"]
                answer = dict(order="END_TURN")
            else:
                allowed = request["response_format"]["json_schema"]["schema"]["properties"]["kind"]["enum"]
                assert "DUEL" in allowed, allowed
                answer = dict(kind="DUEL", reply="")
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.rfile = io.BytesIO(raw)
        return super().do_POST()


def snapshot(p):
    return stored(p.folder)[1]

def ac(armor, shield, style):
    return {None: 12, "CHAIN_MAIL": 16, "LEATHER": 13, "SCALE_MAIL": 16}[armor] + 2 * shield + int(
        armor is not None and style == "DEFENSE")


def projection(p, style, expected_ac):
    own = snapshot(p)["base"]["sheets"][p.view["seat"]]
    expected = dict(own)
    if style is not None:
        expected["fightingStyle"] = style
    # CampaignCanonicalJson orders the two sets in the projection, not in the raw input receipt.
    def canonical(sheet):
        return dict(sheet, classSkills=sorted(sheet["classSkills"]), expertise=sorted(sheet["expertise"]))
    assert canonical(p.view["sheet"]) == canonical(expected), "Wrong active style or another seat's sheet"
    assert p.view["stats"]["ac"] == expected_ac
    assert snapshot(p)["actors"][p.view["seat"]]["armorClass"] == expected_ac
    assert "actors" not in p.view and "sheets" not in p.view
    if style is None:
        assert "fightingStyle" not in own and "fightingStyle" not in p.view["sheet"]

def setup(home, folder, env, model, classes, styles, armors, shields, weapon=False):
    folder.mkdir(mode=0o700)
    model.calls, model.public, model.review_windows = [], [], []
    model.reviews, model.resting, model.duel = 1, False, False
    p = model.active = endings["Ending"](home, folder, env, model)
    p.handoffs, p.restarts = 0, 0
    p.classes = dict(zip((f"p{i + 1}" for i in range(len(classes))), classes))
    p.step("CREATE", starter="p1", heroes=[dict(seat=s, character=f"Испытатель {i + 1}", basis=b, skin=None)
           for i, (s, b) in enumerate(p.classes.items())], premise=bots["PREMISE"])
    p.step("ACCEPT")
    for index, (seat, basis) in enumerate(p.classes.items()):
        p.seat(seat)
        sheet = dict(bots["SHEET"], classSkills=growth["CLASS_SKILLS"][basis],
                     armor=armors[index], shield=shields[index])
        if p.view["spellOptions"]:
            sheet["spells"] = [p.view["spellOptions"][0]]
        for invalid in INVALID + (() if basis == "FIGHTER" else STYLES):
            p.reject("SHEET", **sheet, fightingStyle=invalid)
        if styles[index] is not None:
            sheet["fightingStyle"] = styles[index]
        if weapon:
            sheet.update(weapon="weapon:longsword", weaponAbility="STR")
        command = p.step("SHEET", **sheet)
        projection(p, styles[index], ac(armors[index], shields[index], styles[index]))
        p.checkpoint(command)
    return p

def advance(p, styles, armors, shields):
    p.seat("p1")
    growth["scene"](p)
    assert p.view["growth"]["mode"] == "REVIEW"
    p.reject("GROWTH", decision="REVIEW", fightingStyle="DEFENSE")
    p.checkpoint(p.step("GROWTH", decision="REVIEW"))
    assert p.view["growth"]["mode"] == "CHOOSE"
    for index, (seat, basis) in enumerate(p.classes.items()):
        p.seat(seat)
        for invalid in INVALID + (() if basis in ("FIGHTER", "PALADIN", "RANGER") else STYLES):
            p.reject("GROWTH", decision="FIXED", fightingStyle=invalid)
        before, calls = copy.deepcopy(snapshot(p)), list(p.model.calls)
        fields = {} if styles[index] is None else dict(fightingStyle=styles[index])
        command = p.step("GROWTH", decision="ROLL" if index % 2 else "FIXED", **fields)
        p.checkpoint(command)
        current = snapshot(p)
        award = current["growth"]["gains"][seat]
        face, die = award["face"], growth["DICE"][basis]
        assert (type(face) is int and 1 <= face <= die) if index % 2 else face is None
        assert award["gain"] == (max(1, face + 2) if face is not None else die // 2 + 3)
        assert award.get("fightingStyle") == styles[index]
        assert ("fightingStyle" in award) == (styles[index] is not None)
        effective = styles[index] or before["base"]["sheets"][seat].get("fightingStyle")
        expected = advanced_actor(before["actors"][seat], basis, award, ac(armors[index], shields[index], effective))
        assert current["actors"][seat] == expected, "Growth healed wounds, refreshed resources or failed AC replacement"
        assert current["minute"] == before["minute"] and p.model.calls == calls
        projection(p, effective, expected["armorClass"])
        p.call(dict(command, input=dict(command["input"], fightingStyle="DEFENSE" if styles[index] != "DEFENSE" else STYLES[1])), 409)
        p.resume(command)
        p.reject("GROWTH", decision="FIXED", fightingStyle="DEFENSE")

def advanced_actor(old, basis, award, armor_class):
    expected = copy.deepcopy(old)
    expected.update(currentHp=old["currentHp"] + award["gain"], maxHp=old["maxHp"] + award["gain"],
                    availableHitDice=old["availableHitDice"] + [growth["DICE"][basis]], armorClass=armor_class)
    for slot in expected["slots"]:
        slot["maximum"] = 2 if basis in ("PALADIN", "RANGER", "WARLOCK") else 3
    for pool in expected["resources"]:
        if pool["pool"] == "LAY_ON_HANDS":
            pool.update(left=pool["left"] + 5, maximum=10)
    return expected

def finish(p):
    rows, final = stored(p.folder)
    assert [row[2:6] for row in rows] == p.events
    deltas = verify(p.folder, rows, final)
    p.checkpoint()
    write(p.folder / "views.json", p.views)
    p.restart()
    return dict(revisions=len(rows), deltas=deltas, restarts=p.restarts, streamProcesses=p.process_count)

def sheets_and_growth(home, root, env, model):
    p = setup(home, root / "fighter-replacement", env, model, ("FIGHTER", "FIGHTER"), STYLES,
              ("CHAIN_MAIL", "CHAIN_MAIL"), (True, False))
    for seat in p.classes:
        p.seat(seat)
        p.checkpoint(p.step("SECOND_WIND"))
    advance(p, STYLES[::-1], ("CHAIN_MAIL", "CHAIN_MAIL"), (True, False))
    result = [dict(case="fighter-replacement-and-spent-resource", **finish(p))]
    armors, shields = (None, None, "LEATHER", "SCALE_MAIL"), (True, False, False, False)
    p = setup(home, root / "armor-conditions", env, model, ("FIGHTER",) * 4, ("DEFENSE",) * 4, armors, shields)
    advance(p, (None,) * 4, armors, shields)
    result.append(dict(case="shield-only-unarmored-light-medium", **finish(p)))
    for name, classes, styles in (("legacy-omission", ("FIGHTER", "WIZARD"), (None, None)),
                                 ("second-level-classes", ("PALADIN", "RANGER"), STYLES)):
        p = setup(home, root / name, env, model, classes, (None, None), (None, None), (False, False))
        advance(p, styles, (None, None), (False, False))
        result.append(dict(case=name, **finish(p)))
    return result


def strike(p, order):
    for _ in range(40):
        p.reveal()
        battle = p.view["battle"]
        if battle["ended"]:
            assert battle["outcome"] in ("HERO_DEAD", "HERO_STABLE", "NPC_DOWN"), battle
            return dict(status="NATURAL_END_BEFORE_HIT", order=order, outcome=battle["outcome"], lowDamageFacesObserved=False)
        if battle["reaction"]:
            p.step("REACT", accept=False)
        elif battle["next"] == "npc":
            p.step("NPC_STEP")
        elif battle["canAct"]:
            chosen = next((v for v in battle["legal"] if v == order or v == order + ":resident:opening"), None)
            assert chosen is not None, (order, battle["legal"])
            before = snapshot(p)
            command = p.step("BATTLE", order=chosen)
            after = snapshot(p)
            faces = (after.get("party") or after["battle"])["decisions"][-1]["rolls"]
            assert faces and faces[0]["sides"] == 20
            assert all(type(f["result"]) is int and 1 <= f["result"] <= f["sides"] for f in faces)
            face = faces[0]["result"]
            assert p.view["battle"]["hit"] == (face == 20 or face != 1 and face + 2 >= 10), "Style changed attack bonus"
            if p.view["battle"]["hit"]:
                damage = faces[1:]
                sides = {"WEAPON_2H": 10, "WEAPON": 8, "STRIKE": None}[order]
                assert [f["sides"] for f in damage] == ([] if sides is None else [sides] * (2 if face == 20 else 1))
                expected = 1 if sides is None else sum(max(3, f["result"]) if order == "WEAPON_2H" else f["result"] for f in damage)
                assert p.view["battle"]["damage"] == expected, (order, faces, p.view["battle"])
                assert after["minute"] == before["minute"]
                p.checkpoint(command)
                return dict(status="HIT", order=order, rolls=faces, damage=expected, critical=face == 20,
                            lowDamageFacesObserved=any(f["result"] < 3 for f in damage))
        else:
            p.step("BATTLE", order="END_TURN")
    return dict(status="NO_HIT_WITHIN_DECISION_LIMIT", order=order, lowDamageFacesObserved=False)


def combats(home, root, env, model, report):
    report["combat"], report["combatCoverage"] = [], {}
    for order in ("WEAPON_2H", "WEAPON", "STRIKE"):
        covered = False
        for attempt in range(1, 33):
            folder = root / f"{order.lower()}-attempt-{attempt:02d}"
            p = setup(home, folder, env, model, ("FIGHTER",), (STYLES[1],), ("CHAIN_MAIL",), (False,), True)
            model.duel = True
            p.say("Вызываю Эрна на дружеский поединок.")
            p.step("CONFIRM", speed=30)
            row = dict(strike(p, order), **finish(p), attempt=attempt, folder=folder.name)
            report["combat"].append(row)
            covered = row["status"] == "HIT" and (order == "STRIKE" or row["lowDamageFacesObserved"])
            report["combatCoverage"][order] = covered
            write(folder / "proof.json", row)
            write(root / "proof.json", report)
            if covered:
                break
    return all(report["combatCoverage"].values())


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit(__doc__ + "\nAssertions required; NEW_OUTPUT must not exist.")
    home, root = (Path(arg).resolve() for arg in sys.argv[1:])
    assert (home / "bin/server-app").is_file() and (home / "data/catalog-v2.sqlite").is_file()
    root.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", scope="PACKAGED_JVM_STREAM_SQLITE", provider="SCRIPTED", playerController="SCRIPTED",
                  distribution=str(home), maxIndependentFightsPerOrder=32, sourceSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))},
                  limitation="No live AI, browser, physical phone or human acceptance; spell and opportunity damage not exercised")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.calls, model.failures = [], []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_AI_MODEL="scripted-fighting-styles", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        try:
            report["tables"] = sheets_and_growth(home, root, env, model)
            complete = combats(home, root, env, model, report)
            assert not model.failures, model.failures
            report["status"] = "PASS" if complete else "INCONCLUSIVE"
        except Exception as error:
            report.update(status="FAIL", error=type(error).__name__ + ": " + str(error))
            (root / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            raise
        finally:
            if hasattr(model, "active"):
                write(model.active.folder / "views.json", model.active.views)
                model.active.restart()
            report["providerFailures"] = model.failures
            write(root / "proof.json", report)
            model.shutdown()
    print(json.dumps(report, ensure_ascii=False), flush=True)
    return 0 if report["status"] == "PASS" else 2


if __name__ == "__main__":
    raise SystemExit(main())
