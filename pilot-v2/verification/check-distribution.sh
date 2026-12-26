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
phone_table="$PWD/../ops/pilot-2.0/lan/examples/table.json"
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
scene table review 0 p1 examples/speech.json examples/proposal.json | grep -Fx 'AWAIT_CONFIRMATION MOVE'
scene table review 0 p1 examples/speech.json examples/invalid-cancel.json | grep -Fx 'REJECTED SCHEMA'
scene table review 0 p2 examples/speech.json examples/proposal.json | grep -Fx 'REJECTED SOURCE'
echo 'Intent proposal without execution PASS'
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

phone() {
    bash bin/server-app --phone data/catalog-v2.sqlite "$run/phone" "$phone_table" "$@"
}
phone init >"$run/hand-0"
phone reveal 0 >"$run/view-0"
phone answer 0 DECLINE >"$run/hand-1"
phone init >"$run/reopened-1"
cmp "$run/hand-1" "$run/reopened-1"
phone reveal 1 >"$run/view-1"
phone answer 1 ACCEPT >"$run/hand-2"
if phone answer 1 ACCEPT >"$run/duplicate" 2>&1; then exit 1; fi
phone status >"$run/reopened-2"
cmp "$run/hand-2" "$run/reopened-2"
phone reveal 2 >"$run/view-2"
python3 -B - "$run" "$phone_table" <<'PY'
import json, pathlib, sys
root, sample = map(pathlib.Path, sys.argv[1:])
seats = json.loads(sample.read_text())['seats']
for revision, seat in enumerate([2, 3, 1]):
    assert json.loads((root / f'hand-{revision}').read_text()) == {'revision': revision, 'seat': seat}
    view = json.loads((root / f'view-{revision}').read_text())
    assert view['seat'] == seat and view['revision'] == revision
    assert view.get('message', '') == seats[seat-1]['whisper']
    if revision < 2:
        assert view['phase'] == 'OPPORTUNITY' and view['targetSeat'] == 1
        assert view.get('remaining') is None and view.get('hp') is None
    else:
        assert view['phase'] == 'MOVED' and view['remaining'] == 25 and 0 < view['hp'] <= 20
PY
printf 'Phone seat, restart, decline, accept and stale answer PASS\n'

rest() {
    bash bin/server-app --rest data/catalog-v2.sqlite "$run/recovery" rest-1 "$@"
}
rest start examples/short-rest.json >"$run/rest0"
rest spend 0 p1 8 >"$run/rest1"
rest read >"$run/reopen"
cmp "$run/rest1" "$run/reopen"
rest finish 1 p1 >"$run/rest2"
python3 - "$run" <<'PYREST'
import json, sys, pathlib
root = pathlib.Path(sys.argv[1])
a,b,c = [json.loads((root / f"rest{i}").read_text()) for i in range(3)]
assert a["hp"]==3 and a["available"]==[8,8,6]
assert 1<=b["lastRoll"]<=8 and b["lastDie"]==8 and b["lastRecovered"]==b["lastRoll"]+1
assert b["hp"]==3+b["lastRecovered"] and b["available"]==[8,6] and b["revision"]==1
assert c==dict(b, closed=True, revision=2)
PYREST
echo 'Short rest spend, restart and finish PASS'

bash bin/server-app --breath data/catalog-v2.sqlite examples/fire-cone.json >"$run/fire.txt"
grep -Fx 'Shared fire damage: 56' "$run/fire.txt"
grep -Fx 'scout saved=false damage=56 hp=4' "$run/fire.txt"
grep -Fx 'guard saved=true damage=28 hp=32' "$run/fire.txt"
test "$(wc -l <"$run/fire.txt")" = 3
echo 'Shared fire cone and cover PASS'

phone_table="${phone_table%/*}/map-table.json"
phone init >"$run/map-hand"
phone answer 0 DECLINE >"$run/map-first"
phone answer 1 DECLINE >"$run/map-second"
phone reveal 2 | grep -F '"remaining":25'
scene social create examples/situation.json examples/contacts.json
scene social exchange 0 p1 examples/wheel.json >"$run/wheel"
scene social chain wheel clerk ferryman FEWEST | grep -F '"links":["market"]'
scene social chain wheel clerk ferryman MOST_RELIABLE | grep -F '"reliability":0.855'
scene social tell 1 examples/letter.json
scene social tell 2 examples/crossing.json
scene social journal ferryman | grep -F 'Кажется, телега снова на ходу.'
scene social journal stranger | grep -F '"heard":[]'
echo 'Map walk and rumor chain PASS'
if printf '%s\n' '1' 'Лес' 'Ива' 'BARD' '' | AETHERION_AI_PORT=0 python3 -B examples/evening.py new offline --home "$run/evening" >"$run/offline" 2>&1; then exit 1; fi
grep -F 'Повторите с последней записи.' "$run/offline"
echo 'Unavailable AI never requests a human GM PASS'

python3 -B - <<'PY'
import json
import subprocess

def search(request):
    result = subprocess.run(
        ["bash", "bin/server-app", "--catalog-search", "data/catalog-v2.sqlite"],
        input=json.dumps(request), capture_output=True, text=True, check=True,
    )
    return json.loads(result.stdout)

terms = search({"dictionary": True})
assert terms["languages"] == {"RU": "ru-RU", "EN": "en-US"}
query = {"all": [
    {"field": "category", "code": "armor:medium"},
    {"field": "base_ac", "min": 14},
    {"field": "stealth_disadvantage", "code": "false"},
    {"field": "base_cost_cp", "max": 40000},
]}
for locale, expected in (("RU", "Кираса"), ("EN", "Breastplate")):
    answer = search({"filter": query, "locale": locale})
    assert answer["total"] == 1
    match, = answer["matches"]
    assert (match["id"], match["name"]) == ("armor:breastplate", expected)
query["all"].append({"field": "magic_nature", "code": "confirmed_no"})
assert search({"filter": query}) == {"total": 0, "matches": []}
print("Typed selection, language dictionary and unknown magic PASS")
PY
