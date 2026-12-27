# ADR-0068 · Optional offline help on the active hero sheet

Accepted for Pilot 2. The external API and MCP review is design input. A source
labelled 2024 does not establish the exact revision, license or mechanical
coverage of any one field. Only the existing hash-pinned catalog and its
separately pinned translations supply this first read-only provider.

## Contract

The server reads AETHERION_REFERENCE_CONFIG from its own environment. Absence
or an explicit disabled profile keeps the original response. A complete local
profile fixes schemaVersion 1, enabled true, mode LOCAL_ONLY, edition srd-2024,
license CC-BY-4.0, readOnly true and provider local-srd-sqlite. Reject unknown
keys, duplicate keys, extra documents and any provider command, URL or alternate
path in the JSON. Failure disables this optional feature with a fixed diagnostic.
It cannot turn a committed move into an error or a retry.

After personal projection in PLAY with a sheet, the server can attach
`referenceCards` only for equippedWeapon.id, selectedSpells and prepared Cure
Wounds. Use deterministic distinct ids, 1–4 cards or omit the field. Each card
contains exactly id, source (catalog-v2), edition (srd-2024), usage (ADVISORY),
ru and en. Each translation contains name (1–120 UTF-16 units) and description
(1–1200). Display as plain text. Names never choose a record. The edition is
the rules family of this local catalog, not certification of all 5.2.1 fields.
The server allows only accepted weapons and spells in their proper roles.

No free text, arbitrary browser lookup, monster data, contacts, effect grants,
new permissions, extra save fields, model inputs, remote fetches or browser
persistence. HANDOFF has exactly phase, revision and seat. Rebuild help from
the current projection on resume. It does not enter an operation digest, a
receipt, a campaign event or a model prompt. Turning it off preserves the game.

## Verification

Exercise disabled, invalid, cross-seat, handoff, legacy, damaged projection,
restart and duplicate-id cases. Check RU/EN rendering, stable revisions and
unchanged save bytes on reads. Any later network provider, cache, MCP access
or model integration requires separate design and evidence for source,
edition, attribution and privacy. Public metadata probing stays opt-in tooling.
