#!/usr/bin/env python3
"""Produce a retained fixture with only the explicitly supplied historical JVM jars."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("historical_distribution", type=Path)
parser.add_argument("output_directory", type=Path)
parser.add_argument("--compiler-classpath", required=True,
                    help="Classpath for Kotlin 2.1.21 K2JVMCompiler and its dependencies")
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
old = args.historical_distribution.resolve()
output = args.output_directory.resolve()
output.mkdir(parents=True, exist_ok=False)
fixtures = root / "arch-tests/src/test/resources/legacy-v1-544da1c"
generator = Path(__file__).with_name("GenerateLegacyV1.kt")
jars = sorted((old / "lib").glob("*.jar"))
if not jars:
    parser.error("Historical distribution has no runtime jars")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


expected = json.loads((fixtures / "provenance.json").read_text())
if {jar.name: digest(jar) for jar in jars} != expected["runtimeJars"]:
    parser.error("Runtime jars differ from the pinned historical 544da1c distribution")
if digest(old / "data/catalog-v2.sqlite") != expected["historicalCatalogFileSha256"]:
    parser.error("Catalog differs from the pinned historical distribution")
classpath = os.pathsep.join(map(str, jars))
classes = output / "classes"
subprocess.run([
    "java", "-cp", args.compiler_classpath, "org.jetbrains.kotlin.cli.jvm.K2JVMCompiler",
    "-no-stdlib", "-no-reflect", "-classpath", classpath,
    "-d", str(classes), str(generator),
], check=True)
subprocess.run([
    "java", "-cp", str(classes) + os.pathsep + classpath, "GenerateLegacyV1Kt",
    str(old / "data/catalog-v2.sqlite"), str(output), str(fixtures),
], check=True)
for recipe in fixtures.glob("*.json"):
    if recipe.name != "provenance.json":
        shutil.copyfile(recipe, output / recipe.name)
provenance = {
    "sourceCommit": "544da1c04ee9abb26ee7b0e094fc26f5adb1ffbd",
    "producer": "Unmodified historical ItemSession.create and SqliteCampaignStorageAdapter, "
                "invoked by GenerateLegacyV1.kt with only historical distribution jars",
    "saveSchemaVersion": 1,
    "campaigns": ["legacy-key", "legacy-container", "legacy-weapon-light"],
    "syntheticDataOnly": True,
    "historicalCatalogFileSha256": digest(old / "data/catalog-v2.sqlite"),
    "runtimeJars": {jar.name: digest(jar) for jar in jars},
    "generatorSha256": digest(generator),
}
(output / "provenance.json").write_text(json.dumps(provenance, indent=2) + "\n")
names = ["campaigns.sqlite", "key.json", "container.json", "weapon-light.json", "provenance.json"]
(output / "SHA256SUMS").write_text("".join(
    digest(output / name) + "  " + name + "\n" for name in sorted(names)
))
print(output)
