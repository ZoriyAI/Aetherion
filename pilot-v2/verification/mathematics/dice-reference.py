"""Regenerate the offline distribution fixture with Icepool, independently of the JVM."""
import argparse
from pathlib import Path

import icepool


def distributions():
    yield "d20", icepool.d20
    yield "advantage", icepool.d20.highest(2)
    yield "disadvantage", icepool.d20.lowest(2)
    yield "cancel", icepool.d20
    styles = {
        "AS_ROLLED": icepool.d6,
        "GREAT_WEAPON_FIGHTING": icepool.d6.map(lambda face: max(3, face)),
    }
    for style, die in styles.items():
        for number in (2, 4):
            for bonus in (0, 3):
                yield f"{style}_{number}d6_{bonus}", (number @ die) + bonus


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Write a new candidate file instead of checking the committed one")
    args = parser.parse_args()
    if icepool.__version__ != "2.2.2":
        raise SystemExit("Install the version pinned in requirements-dice.txt")
    lines = []
    for case, die in distributions():
        for value, count in die.items():
            lines.append(f"{case}\t{value}\t{count}\n")
    expected = "".join(lines).encode("ascii")
    if args.output:
        with args.output.open("xb") as output:
            output.write(expected)
        return
    fixture = Path(__file__).resolve().parents[2] / "core-rules/src/test/resources/math/icepool.tsv"
    if fixture.read_bytes() != expected:
        raise SystemExit("Icepool distribution mismatch. Generate a separate candidate with --output to inspect it.")
    print(f"Icepool {icepool.__version__}: {len(lines)} exact histogram bins match")


if __name__ == "__main__":
    main()
