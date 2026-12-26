---
name: aetherion-mobile-lan-i18n
description: Use when implementing or testing Aetherion's browser/mobile LAN client (mobile-shell/src/browser/guest.mjs, MobileSessionClient.ts, T-04, GEM-006), shared-phone seat handoff, seat-scoped whisper/secret isolation, SSE updates, or RU/EN client-i18n localization parity. Do NOT use for Kotlin core-rules math.
license: MIT
metadata:
  domain: mobile-lan-i18n
  project: aetherion-pilot-2.0
  version: "2.0.1"
---

# Aetherion Mobile Shell, LAN Table & RU/EN i18n (`T-04`)

## Purpose
Deliver a reliable **single-URL browser experience** on phones over local Wi-Fi/LAN for 1–4 players (including shared-phone pass-and-play and Day-2 resume) with **zero secret leaks between seats** and **100% RU/EN localization parity**.

## Current boundary

The URL loads our mobile-shell client. Common play is public at the shared table. Private whispers, combat and rest in this same session are acceptance targets. Do not infer an SSE endpoint or per-player authentication. Require RU/EN keys in the actual campaign dictionary and check rendering in both languages.

## When to Use
- T-04 uses mobile-shell/src/browser/campaign.mjs, campaign-client.mjs, campaign-view.mjs, campaign-words.mjs, campaign-sheet.mjs and ops/pilot-2.0/lan. Trace POST /api/campaign before changing a transport.
- Wiring campaign creation, free-text player utterances, reaction prompts, seat handoff screens, and Day-2 resume over HTTP/SSE.
- Adding or auditing UI strings, shared phone privacy and local transport. Pin test counts to the exact build.

## Non-Negotiable Mobile, Privacy & i18n Invariants

1. **Seat-Scoped Whisper & Secret Isolation (`T-04` critical `failure_guard`)**
   - Resolve the current seat from the committed session. Never trust a caller-selected seat as proof of identity. Server-filter the response. Apply the same constraints to any future event stream.
   - Never ship another seat's private whisper, hidden inventory note, or GM-only secret in the JSON payload and merely hide it with CSS!
   - **Shared-Phone Seat Handoff**: When switching seats on one phone, clear the previous seat's private panel behind an explicit *"Pass phone to [Player] -> Tap to reveal"* privacy curtain before rendering the next seat's whispers.

2. **Single-URL Campaign Flow & Day-2 Resume**
   - Opening the LAN URL must support the complete loop: create/resume campaign -> `WorldDraft` review -> `CharacterSheetV1` -> free-text turn / `NarrationKind.RULE` clarify -> combat / rest -> reload next day from `SqliteCampaignStorageAdapter`.
   - For a 409 in campaign-client.mjs reread the current canonical state. Never replay a stale choice as a fresh action. An exact retry after a lost response may return the saved result.

3. **RU/EN Localization Parity (`client-i18n`)**
   - Read [`references/mobile-seat-whisper-and-i18n.md`](references/mobile-seat-whisper-and-i18n.md).
   - Zero hardcoded Russian or English user-facing strings in `guest.mjs` / TypeScript components — every label, button, error, and status badge must resolve through i18n keys present in **both** RU and EN dictionaries.
   - Keep D&D 2024 mechanical terms consistent across RU/EN (e.g., `Species` / `Вид`, `Origin Feat` / `Черта происхождения`, `Weapon Mastery` / `Оружейное мастерство`).

## Verification Workflow
1. Run `mobile-shell` protocol + e2e tests, including explicit negative test: **leak whisper to wrong seat must FAIL**.
2. Run client-i18n, mobile-shell and LAN checks. At dev.13 the test counts were 46, 19 and 25. Recount on every revision.
3. Verify narrow mobile viewport rendering and zero console errors on desktop + mobile widths.
