"""Execute unmodified, digest-pinned official v11 functions; no copied formulas."""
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
        raise RuntimeError("Official v11 source digest mismatch before execution")
    reference = runpy.run_path(str(source), run_name="economy_parity11_reference")
    functions = {
        "buy": "py_compute_merchant_buy_price",
        "sell": "py_compute_merchant_sell_price",
        "haggle": "py_attempt_influence_haggle",
        "karma": "py_apply_karma_delta",
        "allies": "py_resolve_ally_deployment",
        "rest": "py_attempt_long_rest",
        "xp": "py_random_encounter_xp",
        "weight": "py_check_encumbrance",
        "theft": "py_resolve_merchant_theft",
        "curse": "py_attempt_unattune",
        "travel": "py_travel_pace",
    }
    cases = json.load(sys.stdin)
    results = [reference[functions[case["operation"]]](*case["args"]) for case in cases]
    if digest() != SOURCE_SHA256:
        raise RuntimeError("Official v11 source changed during execution")
    print(json.dumps({"sourceSha256": SOURCE_SHA256, "results": results},
                     separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
