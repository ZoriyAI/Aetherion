#!/usr/bin/env bash
# Experimental preview: launch a campaign server and shared Unreal display.
set -euo pipefail
# One render-argument owner, callable without starting the engine or services.
configure_render_args() {
  local mode=${AETHERION_UNREAL_RENDER_MODE-offscreen}
  local width=${AETHERION_UNREAL_WIDTH-720}
  local height=${AETHERION_UNREAL_HEIGHT-1280}
  local dimension
  for dimension in "$width" "$height"; do
    if [[ ! $dimension =~ ^[1-9][0-9]{0,3}$ ]] || (( dimension < 128 || dimension > 4096 )); then
      echo 'ERROR stage=unreal-render reason=invalid-dimensions outcome=not-started; AETHERION_UNREAL_WIDTH and AETHERION_UNREAL_HEIGHT must be integers from 128 to 4096.' >&2
      return 1
    fi
  done
  case "$mode" in
    windowed) render_args=(-Windowed) ;;
    offscreen) render_args=(-RenderOffscreen) ;;
    *) echo 'ERROR stage=unreal-render reason=invalid-mode outcome=not-started; AETHERION_UNREAL_RENDER_MODE must be windowed or offscreen.' >&2; return 1 ;;
  esac
  render_args+=("-ResX=$width" "-ResY=$height")
}
if [[ $# -lt 1 || ${1:-} == --help ]]; then
  echo 'Usage: bash start-unreal-stream.sh <Wi-Fi interface> [game port] [stream port] [AI port] [AI model]'
  echo 'Use the bundled Linux runtime or set AETHERION_UNREAL_EDITOR and AETHERION_UNREAL_PROJECT.'
  exit 0
fi
root=$(cd "$(dirname "$0")" && pwd)
source "$root/config/server.env"
configure_render_args
nic=$1
game_port=${2:-$AETHERION_PREVIEW_PORT}
stream_port=${3:-18940}
ai_port=${4:-$AETHERION_AI_PORT}
model=${5:-$AETHERION_AI_MODEL}
streamer_port=${AETHERION_PIXEL_STREAMER_PORT:-18941}
sfu_port=${AETHERION_PIXEL_SFU_PORT:-18942}
for port in "$game_port" "$stream_port" "$streamer_port" "$sfu_port"; do
  [[ $port =~ ^[0-9]+$ ]] && (( 10#$port >= 1024 && 10#$port <= 65535 )) || { echo 'Invalid port' >&2; exit 1; }
done
[[ $game_port != "$stream_port" && $game_port != "$streamer_port" && $game_port != "$sfu_port" && $stream_port != "$streamer_port" && $stream_port != "$sfu_port" && $streamer_port != "$sfu_port" ]] || { echo 'Ports must differ' >&2; exit 1; }
runtime=${AETHERION_UNREAL_RUNTIME:-$root/unreal-runtime}
if [[ -z ${AETHERION_UNREAL_EDITOR:-} && -x $runtime/Aetherion.sh ]]; then
  launch=("$runtime/Aetherion.sh")
else
  editor=${AETHERION_UNREAL_EDITOR:?Set AETHERION_UNREAL_EDITOR or provide the bundled Linux runtime}
  [[ -x $editor ]] || { echo 'UnrealEditor executable not found' >&2; exit 1; }
  project=${AETHERION_UNREAL_PROJECT:-$root/unreal/Aetherion.uproject}
  [[ -f $project ]] || { echo 'Unreal project not found' >&2; exit 1; }
  launch=("$editor" "$project" -game)
fi
address=$(node -e 'const rows=require("node:os").networkInterfaces()[process.argv[1]]?.filter(r=>r.family==="IPv4"&&!r.internal); if(rows?.length!==1) process.exit(1); console.log(rows[0].address)' "$nic")
base=${AETHERION_PREVIEW_HOME:-$HOME/.local/share/aetherion/pilot2-preview}/pixel-stream
sha=$(sha256sum "$root/unreal-stream/pixel-runtime.zip" | cut -d' ' -f1)
runtime="$base/$sha"
mkdir -p "$base/logs"
if [[ ! -f $runtime/.complete ]]; then
  stage=$(mktemp -d "$base/runtime-XXXXXXXX")
  python3 -m zipfile -e "$root/unreal-stream/pixel-runtime.zip" "$stage"
  touch "$stage/.complete"
  mv -T "$stage" "$runtime"
fi
log=$(mktemp -d "$base/logs/run-XXXXXXXX")
echo "Unreal stream logs: $log"
echo "Open http://$address:$stream_port/index.html on the phone after Unreal starts."
# Each child process group belongs to this launch and is stopped on exit.
pids=()
finish() {
  trap - EXIT INT TERM
  for pid in "${pids[@]}"; do kill -TERM -- "-$pid" 2>/dev/null || true; done
  for attempt in {1..10}; do
    alive=0
    for pid in "${pids[@]}"; do kill -0 -- "-$pid" 2>/dev/null && alive=1 || true; done
    (( alive == 0 )) && break
    sleep 1
  done
  for pid in "${pids[@]}"; do kill -KILL -- "-$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
setsid bash "$root/start.sh" "$nic" "$game_port" "$ai_port" "$model" > "$log/campaign.log" 2>&1 & pids+=("$!")
ready=0
for attempt in {1..120}; do
  if python3 -c 'import sys,urllib.request; urllib.request.urlopen(sys.argv[1],timeout=1).close()' "http://$address:$game_port/" 2>/dev/null; then ready=1; break; fi
  kill -0 "${pids[0]}" 2>/dev/null || break
  sleep 1
done
(( ready == 1 )) || { echo "Campaign server did not start. See $log/campaign.log" >&2; exit 1; }
setsid node "$runtime/dist/index.js" --no_config --serve --http_root "$root/unreal-stream" --homepage index.html \
  --player_port "$stream_port" --streamer_port "$streamer_port" --streamer_host 127.0.0.1 \
  --sfu_port "$sfu_port" --sfu_host 127.0.0.1 --max_players 1 --log_folder "$log/signalling" > "$log/signalling.log" 2>&1 & pids+=("$!")
sleep 2
kill -0 "${pids[1]}" 2>/dev/null || { echo "Signalling server failed. See $log/signalling.log" >&2; exit 1; }
culture_args=()
if [[ -n ${AETHERION_UNREAL_CULTURE:-} ]]; then culture_args=("-culture=$AETHERION_UNREAL_CULTURE"); fi
setsid "${launch[@]}" "-abslog=$log/unreal-engine.log" "${render_args[@]}" -vulkan -unattended -NoSound -NoSplash -ForceRes \
  "${culture_args[@]}" \
  -EnablePlugins=PixelStreaming2 "-PixelStreamingConnectionURL=ws://127.0.0.1:$streamer_port" \
  "-AetherionServerOrigin=http://$address:$game_port" > "$log/unreal.log" 2>&1 & pids+=("$!")
wait "${pids[2]}"
