#!/usr/bin/env python3
"""Resolve a portable Jev configuration for the JVM without reading the key."""
import json
import os
from pathlib import Path
import sys
import tempfile


def main():
    if len(sys.argv) != 3:
        raise ValueError("Usage: prepare-jev.py <config> <runtime directory>")
    source = Path(sys.argv[1]).resolve()
    config = json.loads(source.read_text(encoding="utf-8"))
    if not isinstance(config, dict) or type(config.get("enabled")) is not bool:
        raise ValueError("Jev config must contain a boolean enabled field")
    if not config["enabled"]:
        return 3
    if set(config) != {"enabled", "model", "keyFile", "parleyMode"}:
        raise ValueError("Unexpected Jev configuration fields")
    if config["model"] != "typesafe/jev-1.16" or config["parleyMode"] not in ("advise", "observe", "off"):
        raise ValueError("Unsupported Jev model or mode")
    if not isinstance(config["keyFile"], str) or not config["keyFile"]:
        raise ValueError("Jev keyFile must be a path")
    key = Path(os.environ.get("AETHERION_JEV_KEY_FILE") or config["keyFile"])
    if not key.is_absolute():
        key = source.parent / key
    key = key.resolve()
    if not key.is_file():
        return 3
    config["keyFile"] = str(key)
    runtime = Path(sys.argv[2]).resolve()
    runtime.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", prefix="jev-", suffix=".json",
                                     dir=runtime, delete=False) as output:
        json.dump(config, output, ensure_ascii=False)
        output.write("\n")
    print(output.name)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, TypeError) as error:
        print(f"Invalid Jev configuration: {error}", file=sys.stderr)
        sys.exit(1)
