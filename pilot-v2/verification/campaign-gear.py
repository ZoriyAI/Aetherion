"""Weapon history across a published save, consent, a restart, and the first possible Sap.
Run with Python 3, the extracted server, a new proof directory and optionally dev.18.
Append --two-hands to leave p2's second hand free and choose the alternate damage die.
Each step runs a new Kotlin process. Only the model is a local fixture.
"""

import hashlib
import json
import os
import runpy
import sqlite3
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).with_name("campaign-group.py")))
Probe, database, stored = (shared[name] for name in ("Probe", "database", "stored"))
SWORD = "weapon:longsword"
SHEET = dict(strength=15, dexterity=14, constitution=14, intelligence=10, wisdom=12, charisma=8,
             classSkills=["PERCEPTION", "SURVIVAL"], background="SOLDIER", expertise=[],
             armor="CHAIN_MAIL", shield=True, defense="STANDARD", order="NONE")


def create(probe, current, two_hands):
    heroes = [dict(seat=seat, character=seat, basis="FIGHTER", skin=None) for seat in ("p1", "p2")]
    probe.step("CREATE", starter="p1", heroes=heroes, premise="Договор о помощи на пристани")
    probe.step("ACCEPT")
    sheet = probe.step("SHEET", **SHEET, weapon=SWORD, weaponAbility="STR")
    identity = "item:" + sheet["operation"]
    original = probe.home
    before = hashlib.sha256((probe.folder / "campaign.sqlite").read_bytes()).digest()
    probe.home = current
    loaded = probe.call({})
    assert loaded["gameId"] == probe.response["gameId"] and loaded["view"]["revision"] == 3
    assert hashlib.sha256((probe.folder / "campaign.sqlite").read_bytes()).digest() == before
    probe.response = loaded
    assert probe.view["pack"]["items"] == [dict(instanceId=identity, id=SWORD, ability="STR", finesse=False, held=True)]
    probe.step("PASS", next="p2")
    if original != current:
        assert len(list((probe.folder / "backups").iterdir())) == 1
    probe.reveal()
    probe.step("SHEET", **dict(SHEET, shield=not two_hands), masteries=[SWORD])
    assert not probe.view["pack"]["items"]
    probe.step("PASS", next="p1")
    probe.reveal()
    return identity


def transfer(probe, item):
    probe.step("GEAR", action="STOW", instanceId=item)
    for answer in ("DECLINE", "ACCEPT"):
        probe.step("GEAR", action="OFFER", instanceId=item, to="p2")
        probe.reveal()
        assert probe.view["pack"]["offer"] == dict(instanceId=item, id=SWORD, name="p1", **{"from": "p1"})
        assert not probe.view["pack"]["items"]
        probe.reject("GEAR", action=answer, instanceId=item, seat="p1")
        if answer == "ACCEPT":
            probe.resume(probe.step("CONTINUE"))
        probe.resume(probe.step("GEAR", action=answer, instanceId=item))
        probe.reveal()
        assert bool(probe.view["pack"]["items"]) == (answer == "DECLINE")
    probe.reject("GEAR", action="EQUIP", instanceId=item, ability="STR")
    probe.step("PASS", next="p2")
    probe.reveal()
    assert probe.view["pack"]["items"][0]["held"] is False
    probe.reject("GEAR", action="EQUIP", instanceId=item, ability="DEX")
    probe.resume(probe.step("GEAR", action="EQUIP", instanceId=item, ability="STR"))
    assert probe.view["pack"]["items"][0]["held"] is True


def attack(probe, item, two_hands):
    line = dict(seat="p2", kind="FREE", thread=None, words="Вызываю Раду на поединок.")
    probe.step("SPEAK", line=line, confirmed=True)
    probe.step("CONFIRM", speed=30)
    assert probe.view.get("pack") is None
    probe.reject("GEAR", action="STOW", instanceId=item)
    battle = probe.view["battle"]
    if battle["next"] == "npc":
        probe.step("NPC_STEP")
        battle = probe.view["battle"]
    if two_hands:
        # A standalone, pre-roll save for both branches of the packaged LAN browser test.
        with database(probe.folder) as source, sqlite3.connect(probe.folder / "before-grip.sqlite") as target:
            source.backup(target)
    if battle["reaction"]:
        key = "ACCEPT_SAP_2H" if two_hands else "ACCEPT_SAP"
        assert "ACCEPT_SAP" in battle["legal"]
        for option in ("ACCEPT_WEAPON_2H", "ACCEPT_SAP_2H"):
            assert (option in battle["legal"]) == two_hands
        probe.reject("REACT", accept=True, weapon=True, mastery="VEX")
        if not two_hands:
            probe.reject("REACT", accept=True, weapon=True, mastery="SAP", twoHands=True)
        grip = dict(twoHands=True) if two_hands else {}
        cmd = probe.step("REACT", accept=True, weapon=True, mastery="SAP", **grip)
    else:
        key = "SAP_2H:resident:opening" if two_hands else "SAP:resident:opening"
        assert "SAP:resident:opening" in battle["legal"]
        for option in ("WEAPON_2H:resident:opening", "SAP_2H:resident:opening"):
            assert (option in battle["legal"]) == two_hands
        probe.reject("BATTLE", order="VEX:resident:opening")
        if not two_hands:
            probe.reject("BATTLE", order="SAP_2H:resident:opening")
        cmd = probe.step("BATTLE", order=key)
    probe.resume(cmd)
    decision = stored(probe.folder)[1]["party"]["decisions"][-1]
    assert decision["key"] == key
    dice = [roll["sides"] for roll in decision["rolls"]]
    assert dice and dice[0] == 20
    assert all(size == (10 if two_hands else 8) for size in dice if size != 20)
    return cmd["verb"]


def inspect(probe, item):
    rows, payload = stored(probe.folder)
    assert payload["training"] == {"p2": [SWORD]}
    assert [row[2:6] for row in rows] == probe.events
    assert len({row[0] for row in rows}) == 1 and len({row[1] for row in rows}) == 2
    with database(probe.folder) as db:
        history = db.execute("SELECT revision, parent_key, owner_key, held, until_revision "
                             "FROM campaign_weapon_ownership_trail WHERE object_key=? ORDER BY revision", (item,)).fetchall()
    assert [row[1:4] for row in history] == [
        ("hero:p1", "hero:p1", 1), ("hero:p1", "hero:p1", 0),
        ("hero:p1", "hero:p2", 0), ("hero:p1", "hero:p2", 1)]
    assert [row[-1] for row in history] == [row[0] for row in history[1:]] + [None]
    return history


def main():
    two_hands = sys.argv[-1] == "--two-hands"
    args = sys.argv[1:-1] if two_hands else sys.argv[1:]
    if not __debug__ or len(args) not in (2, 3):
        raise SystemExit("Usage: python3 -B campaign-gear.py DIST NEW_FOLDER [OLD_DIST] [--two-hands]")
    current, root = (Path(arg).resolve() for arg in args[:2])
    old = Path(args[2]).resolve() if len(args) > 2 else current
    root.mkdir(mode=0o700, exist_ok=False)
    with HTTPServer(("127.0.0.1", 0), shared["Model"]) as model:
        model.calls = []
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = dict(os.environ, AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="gear-test", AETHERION_RECALL="0")
        env.pop("AETHERION_AI_KEY_FILE", None)
        probe = Probe(old, root, env, model)
        item = create(probe, current, two_hands)
        transfer(probe, item)
        decision = attack(probe, item, two_hands)
        history = inspect(probe, item)
        result = dict(status="PASS", migration=old != current, revisions=len(probe.events), training="p2",
                      decision=decision, twoHands=two_hands, ownership=history, model="fixture")
        (root / "proof.json").write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result))
        model.shutdown()


if __name__ == "__main__":
    main()
