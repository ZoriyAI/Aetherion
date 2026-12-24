#!/usr/bin/env bash
# Independent dev.2 operator utility. Nothing in this directory is loaded by the game.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
archive=$(realpath "${1:?Pass the server-app-2.0.0-dev.zip from v2.0.0-dev.2}")
sha=e13adde582f1b7bbb3d5869c0178ca345d1814abf964c4f3c53a4715050938ac
printf '%s  %s\n' "$sha" "$archive" | sha256sum --check --status -
base="${AETHERION_PREVIEW_HOME:-$HOME/.local/share/aetherion/pilot2-preview}/$sha"
mkdir -p "$base"
run=$(mktemp -d "$base/launch-XXXXXXXX")
python3 -m zipfile -e "$archive" "$run"
exec node preview.mjs "$run/server-app-2.0.0-dev" "$base/samples" "${2:?Pass your Wi-Fi interface name}"
