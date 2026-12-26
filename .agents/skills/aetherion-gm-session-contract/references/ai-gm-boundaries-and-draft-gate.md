# AI-GM Boundaries, `DRAFT -> Canon` Gate & Tabletop Pacing

## 1. Engine vs AI-GM Responsibility Split

| Concern | Owner | Enforcement |
|---|---|---|
| Dice rolls, AC/DC, HP, slots, conditions, turn order | **Kotlin Engine (`core-rules`)** | Deterministic; LLM receives read-only structured result |
| Save persistence & `revision` | **`SqliteCampaignStorageAdapter`** | Transactional `persist-before-narrate` |
| Intent parsing & clarification | **AI-GM Adapter** | Must ask confirmation before committing risky/costly actions |
| Scene description, NPC voice, pacing | **AI-GM Adapter** | Grounded strictly in committed engine events + canon facts |
| Hidden DM secrets & unrevealed clues | **GM-Only State** | Stripped from mobile/SSE player projections |

## 2. `WorldDraft` Lifecycle (`DRAFT -> Canon`)
1. `SEED`: Player describes desired tone, genre, and premise in free text.
2. `DRAFT` stores a provisional setting proposed by the AI Architect. It has no canonical consequences before acceptance.
3. The starter can use `EDIT`, `UNDO` or `REJECT` while reviewing the draft.
4. `ACCEPT` commits the selected draft and enters PLAY. The revision reflects all recorded commands, including edits.

## 3. Live-Table Pacing Checklist (from Aetherion Tabletop Audit)
- **Question != Commitment**: Asking *"How much does the crossing cost?"* is a question for the GM, never auto-deducts coins.
- **No Quantum Ogre Railroading**: If players decline a quest hook, the world moves forward with logical consequences rather than reskinning the same encounter behind the next door.
- **Witness-Scoped Memory**: Only NPCs who observed an action (or heard about it through a plausible channel) know about it.
- **Spotlight Balance**: In 2–4 player sessions, track silent seats and invite quiet players into the scene naturally before advancing high-stakes beats.
