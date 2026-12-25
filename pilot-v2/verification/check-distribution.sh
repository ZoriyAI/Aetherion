#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
run="$(mktemp -d "${TMPDIR:-/tmp}/aetherion-stage1-XXXXXXXX")"
printf 'Retained work directory %s\n' "$run"
archive=server-app/build/distributions/server-app-2.0.0-dev.zip
if command -v unzip >/dev/null && [[ ${PILOT_PYTHON_UNZIP:-0} != 1 ]]; then
    unzip -q "$archive" -d "$run"
else
    python3 -m zipfile -e "$archive" "$run"
fi
home="$run/server-app-2.0.0-dev"
test -s client-i18n/build/THIRD-PARTY-NOTICES.txt
cmp build/generated/licenses/THIRD-PARTY-NOTICES.txt "$home/THIRD-PARTY-NOTICES.txt"
cmp data/catalog-v2.sqlite "$home/data/catalog-v2.sqlite"
test -s "$home/LICENSE-SRD-5.2.1-CC-BY-4.0.txt"
test -s "$home/ATTRIBUTION.md"
cd "$home"
launch() {
    bash bin/server-app data/catalog-v2.sqlite "$run/saves" demo "$@" 2>>"$run/migration.log"
}
launch p1 RU examples/baton.json >"$run/owner-ru.txt"
launch p2 EN >"$run/guest-en.txt"
launch p1 EN >"$run/owner-en.txt"
grep -Fx 'Плазменный фонарь-дубинка — Инженерная дубинка с мощным светодиодным прожектором.' "$run/owner-ru.txt"
grep -Fx 'Unidentified item — Its properties are unknown.' "$run/guest-en.txt"
test "$(wc -l <"$run/guest-en.txt")" = 1
grep -Fx 'Plasma Torch-Baton — An industrial baton with a high-output floodlight.' "$run/owner-en.txt"
printf 'Process restart and observer isolation PASS\n'
bash bin/server-app --inspect data/catalog-v2.sqlite data/stage2-graph.sqlite spell:meteor-swarm >"$run/meteor.txt"
grep -F 'MultipleSpheres(centers=4, radius=Feet(value=40))' "$run/meteor.txt"
bash bin/server-app --replay data/catalog-v2.sqlite examples/strike.json >"$run/strike.txt"
grep -F 'critical=true' "$run/strike.txt"
grep -Fx 'Remaining HP: 9' "$run/strike.txt"

# Each line starts a new JVM. Only the committed decision may advance the interrupted step.
passage() {
    bash bin/server-app --passage data/catalog-v2.sqlite "$run/passages" "$@"
}
passage walk start examples/passage.json >"$run/open.json"
grep -F '"waitingFor":"guard"' "$run/open.json"
passage walk read >"$run/reopened.json"
cmp "$run/open.json" "$run/reopened.json"
passage walk decide 0 guard DECLINE >"$run/declined.json"
grep -F '"remainingFeet":25.0' "$run/declined.json"
grep -F '"completed":true' "$run/declined.json"
passage attack start examples/passage.json >"$run/open-attack.json"
passage attack decide 0 guard ACCEPT >"$run/resolved.json"
passage attack read >"$run/resolved-again.json"
cmp "$run/resolved.json" "$run/resolved-again.json"
printf 'Passage restart, decline and accepted strike PASS\n'

scene() {
    bash bin/server-app --situation data/catalog-v2.sqlite "$run/situations" "$@"
}
scene table create examples/situation.json
scene table exchange 0 p1 examples/question.json >"$run/question.json"
scene table fork 0 branch
scene branch exchange 0 p1 examples/agreement.json >"$run/author.json"
scene branch exchange 0 p1 examples/agreement.json >"$run/retry.json"
cmp "$run/author.json" "$run/retry.json"
scene branch recall clerk >"$run/clerk.json"
scene branch recall p2 >"$run/absent.json"
scene table recall p1 >"$run/original.json"
cmp "$run/question.json" "$run/original.json"
cmp "$run/absent.json" "$run/original.json"
grep -Fx '{"events":[],"ownPromises":[]}' "$run/absent.json"
grep -Fx '{"events":[{"turn":"ask-clerk","fact":"return-agreed"}],"ownPromises":[]}' "$run/clerk.json"
grep -F '"ownPromises":["Вернуть карту до заката"]' "$run/author.json"
printf 'Situation question, fork, witness and promise PASS\n'
