#!/usr/bin/env python3
"""Store an operator-supplied Jev key locally for the bundled configuration."""
import argparse
import getpass
import json
import os
from pathlib import Path
import re

root = Path(__file__).resolve().parent
config = root / "config"
parser = argparse.ArgumentParser()
parser.add_argument("--mode", choices=("advise", "observe", "off"), help="Parley advice mode")
parser.add_argument("--social-mode", choices=("advise", "observe", "off"), help="Independent direct social advice mode")
args = parser.parse_args()
target = config / "jev.json"
if not target.is_file():
    raise SystemExit("Missing config/jev.json")
profile = json.loads(target.read_text(encoding="utf-8"))
if profile.get("keyFile") != "jev.key":
    raise SystemExit("Custom keyFile configured. Supply that file directly.")
key_path = config / "jev.key"
if key_path.exists():
    raise SystemExit("config/jev.key already exists. It was left unchanged.")
key = getpass.getpass("OpenRouter game key (hidden): ").strip()
if not re.fullmatch(r"sk-or-v1-[A-Za-z0-9_-]{45,}", key):
    raise SystemExit("Unexpected OpenRouter key format")
fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as stream:
    stream.write(key + "\n")
if args.mode:
    profile["parleyMode"] = args.mode
if args.social_mode:
    profile["socialMode"] = args.social_mode
if args.mode or args.social_mode:
    target.write_text(json.dumps(profile, indent=2) + "\n", encoding="utf-8")
print("Jev key configured locally:", key_path)
