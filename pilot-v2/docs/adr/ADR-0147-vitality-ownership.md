# ADR 0147. Combatant state across scene boundaries

Accepted for dev.20.28.

## Problem

Rebuilding an actor from an ID and two HP values can lose temporary HP, concentration and spent spell slots. A Kotlin read-only collection can also expose a mutable backing store after a transition. An external write could then change the result of a previously recorded action.

## Decision

* Restore recorded facts through ActorStateCodec.restore. ActorState validates its values on every construction, including internal transitions. Reject invalid saved facts through the existing integrity path. Keep the storage format unchanged.
* Assemble a battle projection through CombatantFactory.assemble. Both fresh construction and restricted copies snapshot conditions, resources, modifiers and recorded condition instances. Equality, hashing and diagnostics use the same field list.
* Use reidentified when only the scene ID changes. The scene adapter remains responsible for its references. Use relocated for a setup or preview, withReadiedResource for an action economy preview, and withModifier or withSituationalModifiers for projection inputs.
* Resolve live movement, costs, damage, concentration, conditions and spell slots with the existing rule owners. A preview may never pay a cost, supply a slot or replace a recorded outcome. There is no public arbitrary replacement of vital statistics.

## Verification and limits

The architecture tests restrict production callers, check bytecode and compile independent Kotlin consumers. A valid restore must compile. Direct actor or combatant construction and a general combatant copy from another module must fail. Fixtures exercise snapshots, collection mutation after transitions, equality and d20 resolution.

Kotlin internal visibility expresses a module contract. It cannot defend against arbitrary JVM reflection, foreign bytecode or malicious code running in the process. Review any new adapter with the same caller checks. A trusted restore boundary still needs a validated origin. No new dependency, migration, external model authority or random number generator is introduced.
