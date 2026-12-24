# ADR 0006. Restore campaign facts and use an expanded, pinned catalog

The audit of 544da1c identified three kinds of information loss before combat. A recipe can recreate the initial item but cannot describe subsequent play. Source properties disappeared between reviewed records and runtime equipment. Two copies of a weapon offered indistinguishable actions.

Persist a versioned state snapshot through a storage adapter. Include campaign identity, pinned source, observers, localization inputs and runtime components. Validate restored state before exposing it. Keep an explicit path for old recipe saves. A reader must reject unsupported versions and mismatched pins without overwriting a campaign.

Build a separate, reproducible expansion of the immutable SQLite source from reviewed JSONL. Keep the old source available for rollback and explicitly verify compatibility for legacy pins. Bind the new digest and schema to release metadata. Preserve nullable facts, distinguish reference records from admitted ones and keep names out of decisions. Additional mechanical capabilities require server policy.

Represent die damage and fixed damage distinctly. Preserve properties, mastery, range, reach, grip and alternate damage through the equipment boundary. Legal actions identify the source entity independently of the target. The observer projection retains responsibility for public references. Equipment policies, including the pilot's two ring slots, are explicit constraints of the pilot. They do not establish universal D&D rules.

For rollback retain original snapshots and binaries. Reopening an old campaign with the old binary requires its matching pre-upgrade save. Never silently downgrade or repin.

Roll difficulty is adjudicated once in core-rules. The observer takes a domain ruling and applies visibility, never a second difficulty calculation. Roll visibility and DC visibility remain independent. Production observer code continues to depend only on the domain. Tests supply rulings from the real rules module.
