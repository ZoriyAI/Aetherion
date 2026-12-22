"""Execute the unmodified v14 author Python as a LEGACY v13 parity oracle.

This oracle deliberately retains the author's half-caster/cloth bugs. Active
TypeScript corrections are tested separately; do not rewrite the author oracle.
"""
import hashlib
import json
import runpy
import sys
from pathlib import Path

SOURCE_SHA256 = "3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9"


def main():
    source = Path(sys.argv[1])
    def digest():
        return hashlib.sha256(source.read_bytes()).hexdigest()
    if digest() != SOURCE_SHA256:
        raise RuntimeError("Author v13 source digest mismatch before execution")
    reference = runpy.run_path(str(source), run_name="core_parity13_reference")
    functions = {
        "mastery": "py_resolve_weapon_mastery",
        "grapple": "py_resolve_grapple_shove",
        "counterspell": "py_resolve_counterspell",
        "inspiration": "py_heroic_inspiration_gain",
        "object": "py_object_damage",
        "cover": "py_cover_bonus",
        "falling": "py_falling_dice",
        "underwater": "py_underwater_attack",
        "suffocation": "py_suffocation_tick",
        "multiclass": "py_multiclass",
        "charge": "py_last_charge",
    }
    cases = json.load(sys.stdin)
    results = [reference[functions[case["operation"]]](*case["args"]) for case in cases]
    if digest() != SOURCE_SHA256:
        raise RuntimeError("Author v13 source changed during execution")
    print(json.dumps({"sourceSha256": SOURCE_SHA256, "results": results},
                     separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
