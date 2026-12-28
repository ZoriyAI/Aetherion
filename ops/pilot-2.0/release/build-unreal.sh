#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
engine=${AETHERION_UNREAL_ENGINE:-}
if [[ -z $engine && -n ${AETHERION_UNREAL_EDITOR:-} ]]; then
  engine=$(cd "$(dirname "$AETHERION_UNREAL_EDITOR")/../.." && pwd)
fi
if [[ -z $engine || ! -x $engine/Build/BatchFiles/Linux/Build.sh ]]; then
  echo 'Set AETHERION_UNREAL_ENGINE to the Unreal Engine/Engine directory.' >&2
  exit 1
fi
project=${AETHERION_UNREAL_PROJECT:-$root/unreal/Aetherion.uproject}
[[ -f $project ]] || { echo 'Unreal project not found' >&2; exit 1; }
"$engine/Build/BatchFiles/Linux/Build.sh" AetherionEditor Linux Development "-Project=$project" -WaitMutex
