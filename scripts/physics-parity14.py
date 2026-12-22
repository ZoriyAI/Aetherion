"""Execute the unchanged, digest-pinned author's v14 physics reference functions."""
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
        raise RuntimeError("Author v14 source digest mismatch before execution")
    reference = runpy.run_path(str(source), run_name="physics_parity14_reference")
    functions = {
        "jump": "py_jump_distances",
        "lift": "py_lift_capacity",
        "hide": "py_hide_action",
        "vision": "py_vision",
        "waterFall": "py_water_fall",
        "flyer": "py_flyer_fall",
        "temperature": "py_extreme_temp",
        "windRain": "py_wind_rain",
        "magicZone": "py_magic_zone",
        "trap": "py_trap_severity",
        "movement": "py_move_cost",
    }
    cases = json.load(sys.stdin)
    results = [reference[functions[case["operation"]]](*case["args"]) for case in cases]
    if digest() != SOURCE_SHA256:
        raise RuntimeError("Author v14 source changed during execution")
    print(json.dumps({"sourceSha256": SOURCE_SHA256, "results": results},
                     separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
