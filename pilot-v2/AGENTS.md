# Aetherion Pilot 2.0

Start from the independent pilot-2.0/kotlin-core line based on 116ce079be2aedc2cca8c642ad6b49aa767470f3.
Use separate pilot-2.0/stage-* branches. Preserve Pilot 1.0, main and review/ue-table-v16. Never force-push.
Read the four engineering standards in docs/standards before editing. Follow the stage order in docs/architecture.
Require an ADR before adding modules, components, effect primitives or protocol fields. Test the real wiring.
Keep IDs, quantities and conditions typed. No text-driven rule decisions, implicit substitutions or secret projections.
Do not use a green component check as evidence of later-stage acceptance. Merge only after the applicable gates pass.
For every release require three cumulative full audits against the books, including replay from a fresh checkout.
Return one ZIP with the complete result for all passes combined, at most 25,000,000 bytes.

For code, enforce MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC and Unicode-3.0.
CC-BY-4.0 is for content only. Package complete third-party notices with distributions.
Only the world-skin Icu4jMessageFormatterAdapter may import ICU4J. Client code uses intl-messageformat
through its adapter. Run the shared MessageFormatterPort contract on both platforms.

## Owner scope after dev.2

Develop and release Pilot 2 only. Freeze Pilot 1, including its maintenance branches.
Treat prior Pilot 1 reports as historical evidence. Do not edit, deploy or request
new patches for Pilot 1. Keep approved reference art and data separate from legacy code.
The Wi-Fi operator preview opens synthetic dev.2 item saves. It is not the gameplay client.
The owner's roadmap is in docs/pilot-2.0/AETHERION-PILOT-2.0-ROADMAP-AND-CODEX-MASTER-PROMPT-RU.md.
Check current implementation before applying old tasks or audit patches.
