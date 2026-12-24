#!/usr/bin/env bash
# Operator-only preview of synthetic saves. Keep previous installations intact.
set -euo pipefail
umask 077
archive=$(realpath "${1:?Pass the server-app-2.0.0-dev.zip}")
nic=${2:?Pass your Wi-Fi interface name}
sha=${3:?Pass trusted ZIP SHA-256 from the matching verification manifest}
[[ "$sha" =~ ^[0-9a-f]{64}$ ]] || { echo 'Invalid expected distribution checksum' >&2; exit 1; }
base="${AETHERION_PREVIEW_HOME:-$HOME/.local/share/aetherion/pilot2-preview}/$sha"
mkdir -p "$base"
base=$(realpath "$base")
cd "$(dirname "$0")"
exec 9>"$base/launch.lock"
flock -n 9 || { echo 'This operator preview is already running' >&2; exit 1; }
python3 -B distribution.py "$archive" "$base" "$sha"
exec node preview.mjs "$base/distribution/server-app-2.0.0-dev" "$base/samples" "$nic" "$sha"
