"""Rebuild the bilingual Markdown matches outside of the running game."""
from argparse import ArgumentParser
from pathlib import Path
from hashlib import sha256
import json
import subprocess
import sys

parser = ArgumentParser()
parser.add_argument("checkout", type=Path, help="OmnisGM-Rules Git checkout")
parser.add_argument("pdf", type=Path, help="SRD 5.2.1, official English PDF")
parser.add_argument("out", type=Path, help="new directory for evidence")
args = parser.parse_args()
base = Path(__file__).resolve().parent
revision = "2cf24d2cf27df4023344acd1ea4d46c726a87d12"

def git(*params):
    return subprocess.check_output(["git", "-C", str(args.checkout), *params], text=True).strip()

if git("rev-parse", "HEAD") != revision or git("status", "--porcelain", "--", "src/dnd/srd-5.2"):
    raise SystemExit("Unexpected or modified OmnisGM source")
if sha256(args.pdf.read_bytes()).hexdigest() != "8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87":
    raise SystemExit("Unreviewed PDF")
cards = (base.parents[1] / "data/srd-2024/reviewed/table.json").read_bytes()
if sha256(cards).hexdigest() != "0e8aea49200d7263f2ba6c5f4c11f204b73e3058396972ff687135be25fcd935":
    raise SystemExit("Review changes to the table before accepting new entries")
targets = {(row["category"], row["slug"]):row for row in json.loads(cards)}
args.out.mkdir(parents=True, exist_ok=False)
for task in ("omni-index", "features", "services", "roleplay"):
    result = args.out / (task + ".json")
    params = [result, args.out / "certificate.json"] if task == "omni-index" else [args.pdf, result]
    subprocess.run([sys.executable, "-B", base / (task + ".py"), args.checkout, *params], check=True)
    for row in json.loads(result.read_bytes()):
        key = (row["category"],row["slug"])
        if targets.pop(key,None) != row:
            raise SystemExit(f"Unreviewed change or duplicate: {key}")
expected_profiles = {"animated-object","otherworldly-steed","giant-insect","draconic-spirit","avatar-of-death"}
if set(targets) != {("creature-profile",slug) for slug in expected_profiles}:
    raise SystemExit("Coverage changed. Keep the old release and review the diff.")
print(json.dumps({"matchedCards":618,"separateEditorialProfiles":sorted(expected_profiles),"revision":revision}))
