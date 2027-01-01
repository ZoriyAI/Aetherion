#!/usr/bin/env bash
set -euo pipefail
if [[ ${1:-} == --help || ${1:-} == -h || $# -lt 1 ]]; then
  echo 'Usage: bash start.sh <Wi-Fi interface> [game port] [AI port] [AI model]'
  echo 'Example: bash start.sh wlo1 18939 8080 qwen4-local'
  exit 0
fi
root=$(cd "$(dirname "$0")" && pwd)
for command in java node python3 flock; do
  command -v "$command" >/dev/null || { echo "Missing prerequisite: $command" >&2; exit 1; }
done
# server.env is an operator-editable shell configuration.
source "$root/config/server.env"
export AETHERION_JEV_WORLD_MODE="${AETHERION_JEV_WORLD_MODE:-advise}"
if [[ -n ${AETHERION_TLS_DIR:-} ]]; then
  export AETHERION_TLS_CERT="$AETHERION_TLS_DIR/server.pem"
  export AETHERION_TLS_KEY="$AETHERION_TLS_DIR/server.key"
fi
export AETHERION_TLS_CERT AETHERION_TLS_KEY AETHERION_SPEECH_PORT AETHERION_NARRATION_PORT AETHERION_GM_VOICE_PORT
export AETHERION_WORLD_SOURCES AETHERION_START_SEATS
if [[ -z ${AETHERION_AI_KEY_FILE:-} ]]; then
  if [[ -f "$root/config/local-model.key" ]]; then
    AETHERION_AI_KEY_FILE="$root/config/local-model.key"
  elif [[ -n ${AETHERION_LOCAL_GATEWAY_KEY_FILE:-} && -f $AETHERION_LOCAL_GATEWAY_KEY_FILE ]]; then
    AETHERION_AI_KEY_FILE="$AETHERION_LOCAL_GATEWAY_KEY_FILE"
  elif [[ -n ${AETHERION_LOCAL_GATEWAY_KEY_FILE:-} ]]; then
    echo 'Local gateway key file unavailable. Set AETHERION_AI_KEY_FILE or config/local-model.key.' >&2
  fi
fi
export AETHERION_PREVIEW_PORT="${2:-$AETHERION_PREVIEW_PORT}"
export AETHERION_AI_PORT="${3:-$AETHERION_AI_PORT}"
export AETHERION_AI_MODEL="${4:-$AETHERION_AI_MODEL}"
if [[ ! ${AETHERION_MODEL_RECOVERY_MS:-0} =~ ^(0|[1-9][0-9]{0,5})$ ]] || (( ${AETHERION_MODEL_RECOVERY_MS:-0} > 120000 )); then
  echo 'AETHERION_MODEL_RECOVERY_MS must be an integer from 0 to 120000.' >&2
  exit 2
fi
export AETHERION_MODEL_RECOVERY_MS="${AETHERION_MODEL_RECOVERY_MS:-0}"
export AETHERION_CAMPAIGN AETHERION_STORY_METRICS AETHERION_RECALL AETHERION_CAMPAIGN_STREAM
export AETHERION_OPENING_ROSTER="${AETHERION_OPENING_ROSTER:-1}"
for name in AETHERION_ARCHITECT_AI_PORT AETHERION_ARCHITECT_AI_MODEL AETHERION_ARCHITECT_AI_KEY_FILE; do
  if [[ -v $name ]]; then export "$name"; fi
done
if [[ -n ${AETHERION_AI_KEY_FILE:-} ]]; then export AETHERION_AI_KEY_FILE; fi
export AETHERION_REFERENCE_CONFIG="${AETHERION_REFERENCE_CONFIG:-$root/config/reference-local.json}"
export AETHERION_KNOWLEDGE_CONFIG="${AETHERION_KNOWLEDGE_CONFIG:-$root/config/knowledge-tools-public.json}"
export AETHERION_PREVIEW_HOME="${AETHERION_PREVIEW_HOME:-$HOME/.local/share/aetherion/pilot2-preview}"
# Older operator profiles also receive the default. Never install or import packages at startup.
export AETHERION_OPTIMIZER="${AETHERION_OPTIMIZER-1}"
case "$AETHERION_OPTIMIZER" in
  0) unset AETHERION_ORTOOLS_PYTHON ;;
  1)
    export AETHERION_ORTOOLS_PYTHON="${AETHERION_ORTOOLS_PYTHON-$AETHERION_PREVIEW_HOME/optimizer/venv/bin/python}"
    if [[ $AETHERION_ORTOOLS_PYTHON != /* || $AETHERION_ORTOOLS_PYTHON == *$'\n'* || $AETHERION_ORTOOLS_PYTHON == *$'\r'* ]]; then
      echo 'OPTIMIZER level=ERROR stage=CONFIG reason=INVALID_PYTHON_PATH outcome=REJECTED' >&2
      exit 2
    fi
    if [[ ! -f $AETHERION_ORTOOLS_PYTHON || ! -x $AETHERION_ORTOOLS_PYTHON ]]; then
      echo 'OPTIMIZER level=WARN stage=CONFIG reason=INTERPRETER_UNAVAILABLE outcome=OFFLINE' >&2
    fi
    ;;
  *)
    echo 'OPTIMIZER level=ERROR stage=CONFIG reason=INVALID_ENABLE_VALUE outcome=REJECTED' >&2
    exit 2
    ;;
esac
if [[ -n ${AETHERION_JEV_KEY_FILE:-} ]]; then export AETHERION_JEV_KEY_FILE; fi
jev_config="${AETHERION_JEV_CONFIG:-$root/config/jev.json}"
if [[ ${AETHERION_JEV_ENABLED:-0} == 1 ]]; then
  if [[ ! -f $jev_config ]]; then echo "Missing Jev configuration: $jev_config" >&2; exit 1; fi
  if resolved=$(python3 -B "$root/prepare-jev.py" "$jev_config" "$AETHERION_PREVIEW_HOME/jev-config"); then
    export AETHERION_JEV_CONFIG="$resolved"
    echo 'Jev configured.'
  else
    status=$?
    if [[ $status != 3 ]]; then exit "$status"; fi
    unset AETHERION_JEV_CONFIG
    echo 'Jev configured but disabled or key absent. See python3 configure-jev.py'
  fi
else
  unset AETHERION_JEV_CONFIG
  echo 'Jev disabled in config/server.env.'
fi
export AETHERION_PREVIEW_PORT AETHERION_AI_PORT AETHERION_AI_MODEL
read -r AETHERION_RELEASE < "$root/release-version.txt"
export AETHERION_RELEASE
archive="$root/server-app-2.0.0-dev.zip"
read -r checksum _ < "$root/server-app.sha256"
logs="$AETHERION_PREVIEW_HOME/$checksum/logs"
mkdir -p "$logs"
log=$(mktemp "$logs/server-XXXXXXXX.log")
echo "Server log: $log"
bash "$root/lan/run.sh" "$archive" "$1" "$checksum" 2>&1 | tee -a "$log"
