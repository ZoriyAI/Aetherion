#!/usr/bin/env python3
"""Rebuild fresh scripted campaigns from events, then reject changes in memory only.

Pass one or more test output directories. Requires the matching Pilot source tree.
No model, network or write access to the game is needed.
"""
import argparse
import copy
import json
import runpy
from pathlib import Path

agency = runpy.run_path(str(Path(__file__).with_name("campaign-player-agency.py")))


def verify(folder):
    with agency["database"](folder) as db:
        agency["growth"]["verify_current_schema"](db)
        counts = db.execute(
            "SELECT count(*), count(DISTINCT operation), max(revision) FROM campaign_events"
        ).fetchone()
        assert counts[0] == counts[1] == counts[2] and counts[0] > 0, "EVENT_COUNT_OR_OPERATION_MISMATCH"
    rows, final = agency["stored"](folder)
    assert agency["verify_deltas"](folder, rows, final) == counts[0]
    assert final["actors"], "A completed hero sheet is required"
    for field in ("actionTerm", "currentHp"):
        changed = copy.deepcopy(final)
        if field == "actionTerm":
            changed[field] = "SECOND_WIND" if not changed.get(field) else None
        else:
            next(iter(changed["actors"].values()))[field] += 1
        try:
            agency["verify_deltas"](folder, rows, changed)
        except AssertionError as error:
            if str(error) != "REBUILT_SAVE_DIFFERS":
                raise
        else:
            raise AssertionError(f"Undetected change to {field}")
    return counts[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("outputs", type=Path, nargs="+")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Assertions must be enabled")
    saves = set()
    for root in args.outputs:
        found = {path.resolve() for path in root.rglob("campaign.sqlite") if path.is_file()}
        if not found:
            parser.error(f"No campaign.sqlite found in {root}")
        saves.update(found)
    revisions = sum(verify(path.parent) for path in sorted(saves))
    print(json.dumps(dict(status="PASS", databases=len(saves), revisionsIncludingBranches=revisions,
                          rejectedInMemoryChanges=2 * len(saves))))


if __name__ == "__main__":
    main()
