"""Pinned, isolated JSON bridge to the actual unmodified v12 Python reference.

Run with python3 -IB; no copied social formulas and no simulator main execution.
"""
import hashlib
import json
from pathlib import Path
import runpy
import sys

SOURCE_SHA256 = "3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9"
SOURCE = Path(__file__).resolve().with_name("v14_master_dnd2024_world_physics_sim.py")
if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != SOURCE_SHA256:
    raise ValueError("v12 social reference SHA256 changed; review before repinning")
model = runpy.run_path(str(SOURCE))
request = json.load(sys.stdin)
output = {}
for operation, cases in request.items():
    if operation == "codes":
        output[operation] = [model["py_get_alignment_code"](case) for case in cases]
    elif operation == "resonances":
        output[operation] = [model["py_compute_alignment_resonance"](*case) for case in cases]
    elif operation == "influences":
        output[operation] = [model["py_resolve_influence_with_tags"](*case) for case in cases]
    elif operation == "deeds":
        output[operation] = []
        for state, deed, factions in cases:
            first = model["py_evaluate_social_deed"](state, deed, factions)
            repeat = model["py_evaluate_social_deed"](first, deed, factions)
            output[operation].append([first, repeat])
    elif operation == "unusedClamp":
        output[operation] = [model["clamp100_v12"](case) for case in cases]
    else:
        raise ValueError(f"Unknown social parity operation: {operation}")
json.dump(output, sys.stdout, allow_nan=False)
