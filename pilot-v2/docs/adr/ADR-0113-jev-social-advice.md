# ADR 0113 · Optional advice for a direct public social declaration

Amended in dev.20.15 by [ADR 0126](ADR-0126-jev-resident-focus.md). New release profiles
default to advice with a configured game key. Standalone profiles with omitted
modes retain their original behavior. Two public facts about the addressee
can now inform the choice. The original contract and checkpoint follow.

Extends ADR 0056 and 0073 only for an explicit private operator `socialMode` of
`observe` or `advise`. Omission and `off` add zero calls. The global switch wins.
The strict profile accepts the existing fields and optional independent parley
and social modes; unknown fields, null modes and unknown modes fail closed.

Only SPEAK, GM, FREE can assess. Narrow scope: exactly one currently present
resident addressed by their literal full name followed by comma or colon.
Only that current declaration (without the addressed name) and the resident's
actual current need leave the server. Never send history, cast, actor IDs,
private exchanges, cross-seat material, secrets or credentials. No assumption
that a nearby resident witnessed earlier events. Ambiguous identity, missing
need, clarifications, questions, control outcomes and repairs abstain locally.

One bounded batch uses existing transport, exact model validation and strict
scores. Strong contradictory or uncertain answers abstain. Observe preserves
original GM context; advice adds only a typed internal review cue: attend to
need, objection, or willingness to discuss. No free model-written instruction.
The cue cannot grant consent, rewards, gate access, actions, rules outcomes,
rolls or resource changes. GM may ignore it. Kotlin remains sole mechanical
authority. A provider failure preserves the original context; a GM failure is
never retried by this adapter. Repaired proposals do not reassess. An explicit
retry of an unfinished command creates a fresh adapter; committed replay uses
the existing command journal and never requests another assessment.

Tests use injected fictional responses, including abstention and fresh retry.
No live model, physical table or owner acceptance is implied by isolated tests.

Implementation checkpoint (2026-12-29): source inspected by jev_social helper;
`git diff --check` passed. JVM tests are authored but were not run by this helper
under the assigned no-Gradle boundary. Root must run JevSocialTest,
JevServerTest and JevParleyTest before treating this implementation as tested.
No external model call, key access, deployment or physical-table verification
was performed. Acceptance subject: optional social adapter; required evidence
actor: root JVM runner; state: unverified pending runner and later live acceptance.
