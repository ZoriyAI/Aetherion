#!/usr/bin/env bash
# Trusted operator test only. All data including the temporary browser profile stay private.
set -euo pipefail
umask 077
zip=$(realpath "${1:?Server ZIP}")
nic=${2:?Private LAN interface}
expected=${3:?Expected SHA-256}
engine=${4:-chromium}
cd "$(dirname "$0")"
export AETHERION_PREVIEW_HOME=$(mktemp -d "${TMPDIR:-/tmp}/aetherion-table-XXXXXXXX")
export AETHERION_TABLE_FILE="$PWD/examples/table.json"
export AETHERION_PREVIEW_PORT=$(python3 -c 'import socket;s=socket.socket();s.bind(("",0));print(s.getsockname()[1])')
host=$(ip -4 -o addr show dev "$nic" | awk '{print $4}' | cut -d/ -f1)
url="http://$host:$AETHERION_PREVIEW_PORT/"
echo "Private test directory: $AETHERION_PREVIEW_HOME"
start_preview() {
    bash run.sh "$zip" "$nic" "$expected" >>"$AETHERION_PREVIEW_HOME/server.log" 2>&1 &
    pid=$!
    for attempt in {1..100}; do
        kill -0 "$pid" || break
        if curl -q --noproxy '*' -fs "${url}health" | grep -q table-passage; then return 0; fi
        sleep 0.25
    done
    echo 'Table preview unavailable' >&2
    exit 1
}
stop_preview() {
    if [[ -n ${pid:-} ]]; then
        kill "$pid" 2>/dev/null || true
        wait "$pid" || true
        pid=''
    fi
}
trap stop_preview EXIT
start_preview
node verify-table.cjs "$url" start "$AETHERION_PREVIEW_HOME/test.state" "$engine"
stop_preview
start_preview
node verify-table.cjs "$url" resume "$AETHERION_PREVIEW_HOME/test.state" "$engine"
