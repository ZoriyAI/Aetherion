# ADR 0005. Join reviewed weapon mechanics at the repository boundary

The pinned SQLite projection contains numeric equipment data but omits damage type and weapon properties.
Supply those fields from the matching reviewed JSONL resource. Validate its digest and compare exact IDs,
source hashes, mastery and damage on opening the catalog. Preserve the immutable Pilot 1 file.
Only absent and null properties represent an empty list. Malformed, duplicate and unknown values stop loading.
Properties, mastery, typed damage and grip are independent. A fixed damage amount never becomes a simulated die.
Each catalog record exposes the same facts to every consumer. A name or localization cannot influence this join.
