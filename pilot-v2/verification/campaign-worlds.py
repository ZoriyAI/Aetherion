#!/usr/bin/env python3
"""Opt-in operator experiment. Fresh synthetic draft saves, no human rating or external API."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import time

WORLDS = [
    ("harbor", "Лес окружает порт у скал. В тумане лодочники находят обрывки сетей. Мастерская чинит снасти."),
    ("salt", "Пустыня. За право чинить повозки у солёного колодца спорят две артели. Без магии и пророчеств."),
    ("city", "Подземный город из стекла, где школа иллюзий пытается наладить перевозки. Каждый район хранит свой обычай."),
]


def run(home, root, model, port, key):
    root.mkdir(mode=0o700)
    env = {name: os.environ[name] for name in ("PATH", "JAVA_HOME") if name in os.environ}
    env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", AETHERION_AI_MODEL=model, AETHERION_AI_PORT=str(port),
               AETHERION_RECALL="0", AETHERION_STORY_METRICS="1")
    if key:
        env["AETHERION_AI_KEY_FILE"] = key
    reports = []
    for i, (name, words) in enumerate(WORLDS):
        profiles = ["off", "architect"]
        for profile in profiles if i % 2 == 0 else reversed(profiles):
            folder = root / (name + "-" + profile)
            folder.mkdir(mode=0o700)
            env["AETHERION_KNOWLEDGE_CONFIG"] = str(home / "examples" / f"knowledge-{profile}.json")
            assert Path(env["AETHERION_KNOWLEDGE_CONFIG"]).is_file()
            request = dict(expected=0, operation=f"{i+1:032x}", seat="p1", verb="CREATE",
                           input=dict(starter="p1", heroes=[dict(seat="p1", character="Ива", basis="BARD", skin=None)],
                                      premise=words))
            start = time.monotonic()
            result = subprocess.run([home / "bin/server-app", "--campaign", "data/catalog-v2.sqlite", folder],
                                    cwd=home, env=env, input=json.dumps(request), capture_output=True,
                                    text=True, timeout=510, check=True)
            data = json.loads(result.stdout)
            view = data.get("view") or {}
            metrics = [line for line in result.stderr.splitlines() if line.startswith("STORY_METRICS role=ARCHITECT ")]
            valid = (data["status"] == 200 and view.get("phase") == "DRAFT" and view.get("revision") == 1
                     and view.get("company", {}).get("premise") == words and 1 <= len(metrics) <= 2)
            row = dict(name=name, profile=profile, status=data["status"], validated=valid, elapsed=round(time.monotonic()-start, 3),
                       calls=len(metrics), world=view.get("world"), people=view.get("people"))
            reports.append(row)
            (root / "worlds.json").write_text(json.dumps(dict(model=model, drafts=reports), indent=2, ensure_ascii=False))
            print(name, profile, row["status"], row["elapsed"], len(metrics), flush=True)
    assert all(r["validated"] for r in reports), "Some drafts failed validation; inspect the saved report"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--live", action="store_true", required=True)
    args = parser.parse_args()
    run(args.distribution.resolve(), args.output.resolve(), os.environ["AETHERION_AI_MODEL"],
        int(os.environ["AETHERION_AI_PORT"]), os.getenv("AETHERION_AI_KEY_FILE"))
