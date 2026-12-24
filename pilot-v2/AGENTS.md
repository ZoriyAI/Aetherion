# Aetherion Pilot 2.0

## Start here for every Pilot 2 task

Read [the living tabletop guide](docs/TABLETOP-DND-AND-PILOT-2-RU.md) and
[ADR-0015](docs/adr/ADR-0015-one-phone.md) first. Check the actual branch, book
section and campaign facts. Revisit sections 3, 4, 8 and 11–13 before proposing
a change. On a conflict, the latest owner instruction takes precedence.
The older migration schedule, archived reviews, earlier mockups and drafts
cannot override the current purpose, delivery or order of work.

One shared phone, one direct browser link, 1–4 people, no installation, room,
PIN, QR or multi-device setup. Defer networking across devices. Keep Pilot 1 frozen.
The group chooses what to play. The leader describes the setting and opening
situation. Each player chooses their own character, class and actions.
The World Architect develops their premise. A metaclass changes the fiction,
names and descriptions of a class and its abilities, preserving stable IDs,
progression, costs, triggers, timing and effects. No label-driven mechanics.

The GM runs the world under the book rules, accepts unforeseen intentions,
gives room to every player, adjudicates checks and consequences and remembers
them beyond any model context. Ordinary world responses differ from a rules
Reaction. Distinguish explicit rules, GM discretion and unsolved cases.
Kotlin owns mechanics and state. Fixtures belong in tests. No mandatory party,
opening scene, enemy, quest, combat, menu-only choices or preselected outcome.
Prove a new world, an unanticipated choice, and consequences after reload.
Update the guide, affected decisions and entry points together after changes.

Start from the independent pilot-2.0/kotlin-core line based on 116ce079be2aedc2cca8c642ad6b49aa767470f3.
Use isolated pilot-2.0/ branches for each change. Preserve Pilot 1.0, main and review/ue-table-v16. Never force-push.
Read the four engineering standards in docs/standards before editing. Follow the current order in section 11 of the guide.
Require an ADR before adding modules, components, effect primitives or protocol fields. Test the real wiring.
Keep IDs, quantities and conditions typed. No text-driven rule decisions, implicit substitutions or secret projections.
Do not use a green component check as evidence of later-stage acceptance. Merge only after the applicable gates pass.
For every release require three cumulative full audits against the books, including replay from a fresh checkout.
Return independently usable ZIPs, each at most 15,000,000 bytes.

For code, enforce MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC and Unicode-3.0.
CC-BY-4.0 is for content only. Package complete third-party notices with distributions.
Only the world-skin Icu4jMessageFormatterAdapter may import ICU4J. Client code uses intl-messageformat
through its adapter. Run the shared MessageFormatterPort contract on both platforms.

## Owner scope after dev.2

Develop and release Pilot 2 only. Freeze Pilot 1, including its maintenance branches.
Treat prior Pilot 1 reports as historical evidence. Do not edit, deploy or request
new patches for Pilot 1. Keep approved reference art and data separate from legacy code.
The Wi-Fi entry opens sample item saves. Gameplay is a separate milestone.
The dev.1 roadmap is historical. Consult ../docs/pilot-2.0/README.md for current instructions.
Check current implementation before applying old tasks or audit patches.

## Owner decision for Pilot 2 · 2026-12-24

Hearth & Ink (concept A) is the base art direction for 1440x900 and 1920x1080 desktop,
390x844 and 412x915 mobile browser compositions. Concept B is deferred until after release of the base.
Follow docs/adr/ADR-0010-hearth-and-ink.md and the nine pinned reference packs.
No legacy Pilot 1 assets, relabeled operational tools or unapproved screen designs.
Distinguish the item preview, the browser game and future UE rendering. Ask the architect
for explicit rulings and missing screen references before inventing any layout.
Current handoff limit is 15,000,000 bytes per independently verifiable ZIP.


## Owner correction · Wi-Fi entry

Archive 02 and 03/08 assets specify the entry preview only. For the home
Wi-Fi table use one direct link. No QR, PIN, invitations or manual login steps.
This supersedes earlier entry mockups, including any scan and code actions in 07.
Keep saves per browser and guest projections separate. Do not block entry on the 3D GM.

## Owner correction · Browser delivery

Use one local link to load the Pilot 2 client directly in the phone browser.
No iOS or Android companion build, app handoff, install, mandatory shortcut,
scan, access code or manual sign-in. This replaces native delivery in packs 07–10.
Preserve the approved artwork, observer privacy, Kotlin authority and live RU/EN.
A browser may reserve its own controls. Never gate entry on fullscreen support.

## Mobile reference update · dev.3

Use the four approved Hearth & Ink scene layers and their registered hit areas.
Ink belongs on parchment and labels on the actual drawer plates. No dark mobile
panel overlays, raw address blocks, arrow lists, modal over the guest parcel,
or baked text. Reserve safe areas once on #app. The link still opens in the browser.

## Owner decision · reference handoff for each Pilot 2 prerelease

Before inventing any new interaction, gameplay presentation or mobile/desktop
layout, ask the architect in a complete, copyable Russian brief pinned to the
published Pilot 2 source and checksums. Record missing states and unresolved
mechanical choices. Request illustrated RU/EN frames, clean layers, geometry,
interaction and accessibility specifications in independent verified ZIPs.
Only implement approved compositions. Separate protocol proofs from playable
screens and distinguish reference layers from real 3D runtime evidence.

For each cycle the owner relays the architect brief and returns descriptions
and archives. Verify the returned evidence and patches against this branch,
fix the rule owner, run the release gates, then publish the next Pilot 2
prerelease and a new full three-pass brief. No independent simplifications.
