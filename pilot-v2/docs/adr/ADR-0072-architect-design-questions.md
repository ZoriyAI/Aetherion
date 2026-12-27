# ADR 0072 · Optional questions for the Architect

The owner asked for reusable world generators. The Architect may request
a perspective on local life during a draft. An idea is a question, never
an event. The game must not materialize a prewritten quest or an encounter
because a generator selected it.

Use Grammy at preparation time against our own closed vocabulary. Pin the
source and random sequence for reproducibility. The shipped resource contains
only our coded combinations. It needs no scripting library, model key, process,
network or new runtime JAR. Validate uniqueness, membership and coverage.
Do not execute expressions, ingest prose, or accept game-specific strings
from a generator. Reject an unavailable or malformed pack as advisory failure.

Extend the version 2 profile with the optional boolean architectIdeas,
false by default. ADR 0071's one-request budget includes LOCAL_IDEAS.
Only the Architect of a draft can choose a focus. Scope the selection by
coarse public features and focus, never by hero, names, operation, time of day
on the host or retry. Offer two different questions. The role may discard both.
Prefer the player's constraints and existing facts, avoid attributing desires
to a player character, and check all references against the opening. No
suggestion is an inventory item, consent, witness report or committed event.
No game protocol or persistence change. A retry after commit uses the receipt.

Compare identical game inputs with the feature disabled and with selection
enabled. Verify role isolation, the original player premise, no extra callbacks,
no generated player decisions and absence of claims about unearned possessions.
A readable draft and a coherent story remain separate acceptance questions.
