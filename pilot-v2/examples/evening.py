"""Text probe for the local AI-led table. No player, model or campaign state here."""
import argparse
import os
from pathlib import Path

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description="Проба мирной сцены с ИИ-Архитектором и ИИ-ГМ.")
parser.add_argument("mode", choices=("new", "resume"))
parser.add_argument("campaign")
parser.add_argument("--home", type=Path, default=Path.home() / ".aetherion" / "evenings")
options = parser.parse_args()
os.execvp("bash", ["bash", root / "bin/server-app", "--evening", root / "data/catalog-v2.sqlite",
                   options.home, options.campaign, options.mode])
