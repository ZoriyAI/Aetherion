# ADR-0131 — One standing rule for duel and group combat

Accepted for the bounded movement repair on 2026-12-29, including the owner's subsequent decision to drop compatibility for unplayed pilot sessions.

## Rule and problem

SRD 5.2.1, Rules Glossary, Prone (p.186), requires movement equal to half the creature's Speed, rounded down, and forbids standing at Speed zero. The general rounding rule is on p.5. The local primary text is `.local/growth3-gDJ0D40N/srd.txt`, lines 11949–11956 and 302–306.

Duel standing rounded armor/exhaustion-adjusted Speed without mastery. Group standing used mastery-adjusted Speed but did not round down. Admission and execution repeated these policies.

## Decision

Core rules own one standing cost, eligibility and execution policy. Armor-adjusted base Speed enters the existing `walkingSpeed` resolver, including mastery, exhaustion and immobilization. Standing costs `floor(Speed / 2)` and spends movement without an Action or a roll. Both campaign adapters use this policy for admission, projection, execution and replay.

There is no version marker, new saved field, compatibility branch or alternative historical standing algorithm. Existing saved files and retained test evidence are not modified or removed. Unaffected journals retain their format and behavior.

## Explicit old-save boundary

Old group journals with odd effective Speed may reconstruct a different movement remainder because the previous group implementation charged an unrounded half. Old duel journals affected by Slow may also reconstruct a different remainder because their previous standing cost ignored mastery. Under the owner's explicit pilot-only compatibility boundary, these unplayed affected saves are not promised replay equivalence and may be rejected by existing snapshot/history checks. No migration, silent rewriting, weakened integrity checks or separate old mechanic is introduced.

## Verification boundary

Focused tests cover rounded odd Speed, Slow, insufficient movement, unchanged Action/Reaction and dice, duel/group parity, and unchanged serialization without extra fields. Gradle and full packaged acceptance are performed by the root agent separately.
