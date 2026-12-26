# Mobile Shell Seat-Whisper Isolation & RU/EN i18n Contract

The matrix is an acceptance target. Current campaign messages are public. Do not send real secrets until a dedicated server-side projection exists. Send a unique test-only marker through a private path and verify it is absent in other responses, DOM, accessibility tree, speech, history and caches. An absent feature cannot pass a leakage test by returning nothing.

## 1. Server-Side Projection Matrix (Never Filter Secrets in CSS/JS)

| Payload Field | Public Party View | Seat `A` View | Seat `B` View | GM-Only Store |
|---|---|---|---|---|
| Scene description & public log | Visible | Visible | Visible | Visible |
| Public HP / visible conditions | Visible | Visible | Visible | Visible |
| Seat `A` private whisper / secret clue | **STRIPPED** | Visible | **STRIPPED** | Visible |
| Seat `B` private whisper / secret clue | **STRIPPED** | **STRIPPED** | Visible | Visible |
| Unrevealed traps / NPC hidden motives | **STRIPPED** | **STRIPPED** | **STRIPPED** | Visible |

## 2. Shared-Phone Seat Handoff State Machine
1. PASS changes the current phase to HANDOFF. Server returns only phase, revision and next seat in the view. Remove the old panel and text.
2. Screen shows neutral prompt: *"Передайте телефон игроку [B] / Pass phone to [B]"*.
3. REVEAL must match the pending seat and revision. A reload during handoff stays opaque. Reject stale reveals and ignore out-of-order responses. The common log can return after the next seat confirms.

## 3. RU/EN D&D 2024 Glossary Alignment (`client-i18n`)
- `Species` <-> `Вид` (never `Раса` for 2024 UI labels)
- `Background` <-> `Предыстория`
- `Origin Feat` <-> `Черта происхождения`
- `Weapon Mastery` <-> `Оружейное мастерство`
- `Exhaustion` <-> `Истощение` (levels 1–6)
- `Long Rest` / `Short Rest` <-> `Продолжительный отдых` / `Короткий отдых`
