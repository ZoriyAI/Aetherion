"""Check the original architect evidence. References do not grant gameplay capabilities."""
from pathlib import Path
import csv
import hashlib
import json
import re

base = Path(__file__).resolve().parents[1]
root = base/"docs/references/dev4"
manifest = json.loads((root/"manifest.json").read_text())
assert manifest["commit"] == "2d61645d0ad883f7f5b310461725699562f75617"
assert len(manifest["files"]) == manifest["file_count"] == 16
paths = {entry["path"] for entry in manifest["files"]}
assert len(paths) == len(manifest["files"])
assert {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()} == paths | {"manifest.json", "SHA256SUMS.txt"}
sums = {}
for line in (root/"SHA256SUMS.txt").read_text().splitlines():
    value, name = line.split(maxsplit=1)
    assert name not in sums and name in paths | {"manifest.json"}
    sums[name] = value
    assert hashlib.sha256((root/name).read_bytes()).hexdigest() == value, name
assert set(sums) == paths | {"manifest.json"}
for entry in manifest["files"]:
    name = entry["path"]
    assert entry["sha256"] == sums[name] and (root/name).stat().st_size == entry["bytes"], name

def spec(file):
    return json.loads((root/"specs"/file).read_text())

layouts = spec("layouts.json")
assert layouts["pc_tabletop_1440x900"]["private_player_sheets_allowed"] is False
for screen in layouts.values():
    for key, rect in screen.items():
        if isinstance(rect, dict):
            assert 0 <= rect["x"] < rect["x"] + rect["w"] <= 1, key
            assert 0 <= rect["y"] < rect["y"] + rect["h"] <= 1, key
assert spec("motion.json")["reaction_forced_timer_ms"] is None
assert min(t["min_px"] for t in spec("hit-areas.json")["mobile_targets"]) >= 48
messages = json.loads((base.parent/"ops/pilot-2.0/lan/messages.json").read_text())
source = root/"specs/localized-text.csv"
rows = list(csv.DictReader(source.read_text().splitlines()))
for entry in rows:
    for locale in ("EN", "RU"):
        reviewed = messages[locale][entry["key"]]
        assert re.findall(r'{\w+}', reviewed) == re.findall(r'{\w+}', entry[locale])
        assert reviewed == entry[locale].replace("Удерживайте чтобы", "Удерживайте, чтобы")
print(f"Visual evidence: {len(sums)} hashes, {len(rows)} bilingual keys. Gameplay and hit targets require separate verification.")
