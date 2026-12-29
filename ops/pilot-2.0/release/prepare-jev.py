#!/usr/bin/env python3
"""Resolve a portable Jev configuration for the JVM without reading the key."""
import json
import os
from pathlib import Path
import sys
import tempfile


def load_profile(source):
    with source.open("rb") as stream:
        raw = stream.read(4097)
    if not 1 <= len(raw) <= 4096:
        raise ValueError("Jev config must contain 1..4096 bytes")
    config = json.loads(raw.decode("utf-8"))
    if not isinstance(config, dict) or type(config.get("enabled")) is not bool:
        raise ValueError("Jev config must contain a boolean enabled field")
    if not config["enabled"]:
        return None
    required = {"enabled", "model", "keyFile"}
    modes = {"parleyMode", "socialMode"}
    if not required <= set(config) or set(config) - required - modes:
        raise ValueError("Unexpected Jev configuration fields")
    if config["model"] != "typesafe/jev-1.16" or any(
        config[field] not in ("advise", "observe", "off") for field in modes if field in config
    ):
        raise ValueError("Unsupported Jev model or mode")
    if not isinstance(config["keyFile"], str) or not config["keyFile"]:
        raise ValueError("Jev keyFile must be a path")
    return config


def main():
    if len(sys.argv) != 3:
        raise ValueError("Usage: prepare-jev.py <config> <runtime directory>")
    source = Path(sys.argv[1]).resolve()
    config = load_profile(source)
    if config is None:
        return 3
    key = Path(os.environ.get("AETHERION_JEV_KEY_FILE") or config["keyFile"])
    if not key.is_absolute():
        key = source.parent / key
    key = key.resolve()
    if not key.is_file():
        return 3
    config["keyFile"] = str(key)
    encoded = json.dumps(config, ensure_ascii=False) + "\n"
    if len(encoded.encode("utf-8")) > 4096:
        raise ValueError("Resolved Jev config exceeds 4096 bytes")
    runtime = Path(sys.argv[2]).resolve()
    runtime.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", prefix="jev-", suffix=".json",
                                     dir=runtime, delete=False) as output:
        output.write(encoded)
    print(output.name)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, TypeError) as error:
        print(f"Invalid Jev configuration: {error}", file=sys.stderr)
        sys.exit(1)
