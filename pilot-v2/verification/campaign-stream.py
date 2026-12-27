#!/usr/bin/env python3
"""ADR-0066. python3 -B verification/campaign-stream.py DIST PERSONAL_FACTS_DIR NEW_DIR
Only use the synthetic output of campaign-personal-facts.py. No external provider.
"""
import hashlib
import json
import os
from pathlib import Path
import secrets
import sqlite3
import struct
import subprocess
import sys


def frames(rows):
    out = bytearray()
    for index, row in enumerate(rows, 1):
        body = row if isinstance(row, bytes) else json.dumps(row).encode()
        out.extend(struct.pack(">II", index, len(body)) + body)
    return bytes(out)


def exchange(home, game, rows, lose_reply=False):
    env = {key: os.environ[key] for key in ("PATH", "LANG", "JAVA_HOME") if key in os.environ}
    env.update(HOME=str(game), AETHERION_RECALL="0", AETHERION_STORY_METRICS="1")
    result = subprocess.run(["bash", "bin/server-app", "--campaign-stream", "data/catalog-v2.sqlite", str(game)],
                            cwd=home, env=env, input=frames(rows), timeout=45, check=True,
                            stdout=subprocess.DEVNULL if lose_reply else subprocess.PIPE, stderr=subprocess.PIPE)
    assert b"STORY_METRICS" not in result.stderr
    if lose_reply:
        return
    data, responses = result.stdout, []
    for index in range(1, len(rows) + 1):
        seq, size = struct.unpack(">II", data[:8])
        assert seq == index and 0 < size <= 262144 and len(data) >= size + 8
        responses.append(json.loads(data[8:8 + size]))
        data = data[8 + size:]
    assert not data
    return responses


def fingerprint(filename):
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in filename.parent.glob("campaign.sqlite*") if p.is_file() and not p.name.endswith("-shm")}


def count(filename):
    with sqlite3.connect(filename.as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        return db.execute("SELECT COUNT(*) FROM campaign_events").fetchone()[0]


def main(home, source, target):
    proof = json.loads((source / "http-play-save.json").read_text(encoding="utf-8"))
    assert proof["scope"] == "SYNTHETIC_HTTP_INPUT" and proof["seat"] == "p1"
    seed = source / "play-save" / "campaign.sqlite"
    assert fingerprint(seed) == proof["databaseSha256"]
    target.mkdir(mode=0o700)
    db = target / "campaign.sqlite"
    with sqlite3.connect(seed.as_uri() + "?mode=ro", uri=True) as src, sqlite3.connect(db) as dst:
        src.backup(dst)
    before = count(db)
    page = proof["factPageRequest"]
    replies = exchange(home, target, [page, b'{"seat":"p1","seat":"p2"}', b'{} {}', b'{"a":"\xff"}', page])
    assert [r["status"] for r in replies] == [200, 400, 400, 400, 200]
    assert replies[0] == replies[-1] and replies[0]["view"]["factLog"] == proof["expectedFactLog"]
    assert count(db) == before
    handoff = dict(gameId=proof["gameId"], operation=secrets.token_hex(16), seat="p1",
                   verb="PASS", expected=proof["expected"], input={"next": "p2"})
    exchange(home, target, [handoff], lose_reply=True)
    assert count(db) == before + 1
    committed = db.read_bytes()
    responses = exchange(home, target, [
        handoff, dict(handoff, input={"next": "p1"}), dict(handoff, seat="p2"), page,
        dict(handoff, operation=secrets.token_hex(16)), {}, handoff])
    assert [r["status"] for r in responses] == [200, 409, 409, 409, 409, 200, 200]
    assert all(r["view"] is None for r in responses[1:5])
    assert responses[0] == responses[-2] == responses[-1]
    assert responses[0]["view"] == dict(phase="HANDOFF", seat="p2", revision=proof["expected"] + 1)
    assert count(db) == before + 1 and db.read_bytes() == committed
    assert fingerprint(seed) == proof["databaseSha256"]
    print("PASS 3 processes, 13 frames, discarded reply, 1 event, no stale disclosure, original intact")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(*(Path(p).resolve() for p in sys.argv[1:]))
