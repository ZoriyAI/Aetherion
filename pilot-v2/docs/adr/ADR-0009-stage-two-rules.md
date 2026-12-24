# ADR 0009 · First executable Stage 2 rules

This branch starts at dff27db and excludes the unpublished Wi-Fi art experiment.
Keep the original SQLite pin and snapshot v2 format. A weapon's minimum hand
count is immutable. An equipped item's occupied hand count is its current grip.
Only a versatile melee attack made with both hands can use the alternate dice.
A hand change is an explicit server operation on an owned instance. Never infer
this from the displayed name, client, or the existence of an empty hand.

Unknown nature is not identified and never grants an effect. Identification
and detection are separate observer knowledge. The reviewed capability policy
allows unknown inactive items without granting activation or magic detection.

Spell range is typed at ingestion. Geometry is an independently reviewed set of
targeting and effect shapes, separate from casting range. Use an additive graph
tied to the immutable catalog digest. Do not promote reference records to
executable ones. Neither common names nor localized descriptions determine rules.
All 3D distances and mechanical decisions are in Kotlin. An eventual client
renders only an authorized projection. Preserve unsupported cases explicitly.
