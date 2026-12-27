"""Exercise an actual pre-ADR-0076 scripted purchase journal with the new packaged server.
Usage: python3 -B verification/campaign-purchase-upgrade.py DIST OLD_FACT_PROOF NEW_OUTPUT
OLD_FACT_PROOF is the output of dev.19.1 campaign-personal-facts.py, never a live game.
Only the synthetic SQLite backup is opened, with pinned bytes and an empty WAL.
"""

import hashlib
import json
import os
import runpy
import sqlite3
import sys
from pathlib import Path
from types import SimpleNamespace

shared = runpy.run_path(str(Path(__file__).with_name("campaign-group.py")))


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def copy_fixture(proof, dest):
    marker = json.loads((proof / "http-play-save.json").read_text(encoding="utf-8"))
    assert marker["provider"] == "SCRIPTED" and marker["scope"] == "SYNTHETIC_HTTP_INPUT"
    source = proof / "play-save" / "campaign.sqlite"
    assert source.resolve().is_relative_to(proof)
    original = marker["databaseSha256"]["campaign.sqlite"]
    assert digest(source) == original
    wal = source.with_name("campaign.sqlite-wal")
    assert not wal.exists() or wal.stat().st_size == 0
    dest.mkdir(mode=0o700)
    with sqlite3.connect(source.as_uri() + "?mode=ro&immutable=1", uri=True) as old:
        with sqlite3.connect(dest / source.name) as new:
            old.backup(new)
    return source, original, marker


def visibility(folder, state):
    history = state["base"]["story"]["history"]
    purchases = state["market"]["purchases"]
    assert len(purchases) >= 2 and all("position" not in row for row in purchases)
    positions = []
    with shared["database"](folder) as db:
        for purchase in purchases:
            operation = purchase["instanceId"].removeprefix("item:")
            delta, = db.execute("SELECT delta FROM campaign_events WHERE operation=?", (operation,)).fetchone()
            edit, = [e for e in json.loads(delta)["edits"] if e["path"] == ["base", "story", "history"]]
            position = edit["keep"]
            assert edit["tail"] == [history[position]] and history[position]["hero"]["seat"] == purchase["buyer"]
            positions.append(position)
    private = set(positions) | {row["position"] for row in state["journey"]["deeds"]}
    public = [exchange for i, exchange in enumerate(history) if i not in private][-6:]
    assert public and len(set(positions)) == len(purchases)
    return positions, public


def main():
    if not __debug__ or len(sys.argv) != 4:
        raise SystemExit(__doc__)
    home, proof, root = [Path(arg).resolve() for arg in sys.argv[1:]]
    root.mkdir(mode=0o700)
    folder = root / "copy"
    source, original, marker = copy_fixture(proof, folder)
    prior, state = shared["stored"](folder)
    positions, public = visibility(folder, state)
    env = {key: os.environ[key] for key in ("PATH", "JAVA_HOME", "LANG") if key in os.environ}
    env.update(HOME=str(root), AETHERION_RECALL="0", AETHERION_AI_PORT="1", AETHERION_AI_MODEL="unused")
    probe = shared["Probe"](home, folder, env, SimpleNamespace(calls=[]))
    saved = digest(folder / "campaign.sqlite")
    probe.response = probe.call({})
    assert probe.response["gameId"] == marker["gameId"]
    assert probe.view["seat"] == "p1" and probe.view["recent"] == public
    assert probe.call(marker["factPageRequest"])["view"]["factLog"] == marker["expectedFactLog"]
    assert digest(folder / "campaign.sqlite") == saved
    probe.resume(probe.step("CONTINUE"))
    probe.step("PASS", next="p2")
    assert set(probe.view) == {"phase", "revision", "seat"} and probe.view["phase"] == "HANDOFF"
    probe.reveal()
    assert probe.view["seat"] == "p2" and probe.view["recent"] == public
    rows, after = shared["stored"](folder)
    assert rows[:len(prior)] == prior and len(rows) == len(prior) + 3
    assert after["base"]["story"]["history"] == state["base"]["story"]["history"]
    assert [p["position"] for p in after["market"]["purchases"]] == positions
    assert after["market"].get("privateHistoryBefore") is None
    assert digest(source) == original
    result = dict(status="PASS", sourceUnchanged=True, journalPrefix=len(prior), revisions=len(rows),
                  restoredPositions=positions, publicEntries=len(public), continueRetriedOnce=True,
                  freshJvmEveryRead=True, foreignKeyViolations=0, provider="OFF", scope="SCRIPTED_LEGACY_SAVE")
    (root / "proof.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
