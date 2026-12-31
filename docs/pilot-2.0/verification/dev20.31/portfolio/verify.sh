#!/usr/bin/env bash
# Run both halves against one trusted unpacked release and a fresh output path.
set -euo pipefail
if [[ $# != 3 || "$2" != /* || ! -x "$2" ]]; then
  echo 'Usage: bash verify.sh DIST ABSOLUTE_PYTHON NEW_RESULTS' >&2
  exit 2
fi
here=$(cd -- "$(dirname -- "$0")" && pwd)
dist=$1
python=$2
out=$3
"$python" -B "$here/verify_portfolio.py" --jar "$dist/lib/server-app-2.0.0-dev.jar" --out "$out"
javac -proc:none -encoding UTF-8 -cp "$dist/lib/*" -d "$out" "$here/PortfolioProbe.java"
java -Xmx192m -cp "$dist/lib/*:$out" PortfolioProbe "$out/cases.jsonl" "$python"
