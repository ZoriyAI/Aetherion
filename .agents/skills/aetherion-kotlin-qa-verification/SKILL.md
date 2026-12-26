---
name: aetherion-kotlin-qa-verification
description: Use before finalizing any Kotlin PR, bug fix, or release candidate in Aetherion Pilot 2.0 to enforce Clean Architecture (23 ArchUnit tests), ktlint/detekt, Red-Before-Fix regression tests, Mutation Testing (M01-M04 pattern), and dual-mode distribution checks. Do NOT use for initial brainstorming.
license: MIT
metadata:
  domain: kotlin-qa-verification
  project: aetherion-pilot-2.0
  version: "2.0.1"
---

# Aetherion Kotlin QA, ArchUnit & Mutation Verification Gate

## Purpose
Prevent regressions, silent simplifications, and weak happy-path tests across `core-domain`, `core-rules`, `server-app`, `mobile-shell`, and distribution builds.

## When to Use
- Before closing any task from `T-01..T-08` or submitting any Kotlin / catalog / protocol patch.
- When designing negative tests, boundary tests, or mutation kills (`M01..M04` discipline).
- When running pre-delivery verification (`gradlew`, `check-distribution.sh`, `spell-concentration.py`).

See [the Kotlin sheet comparison](scripts/check_sheet_tables.py) for the exact declarations checked. A mismatch can indicate a changed source format. Check SRD 5.2.1 before changing either table.

## Mandatory Engineering Quality Gates

1. **Architectural Layer Discipline (`23` ArchUnit Tests + `ktlint` + `detekt`)**
   - `core-domain` has zero dependency on `server-app`, HTTP, SQLite, or AI adapters.
   - `core-rules` depends only on `core-domain` and deterministic interfaces (injected `DicePort` and clock — zero `System.currentTimeMillis()` or unseeded `Random` inside rule resolution).
   - Never silence `ktlint`, `detekt`, or ArchUnit rules to make a build green.

2. **Red-Before-Fix & Mutation Kill Protocol**
   - Read [`references/mutation-and-negative-tests-map.md`](references/mutation-and-negative-tests-map.md) for the exact negative/mutation test required for each task `T-01..T-08`.
   - For every bug fix: write the failing regression test first (**RED** on unmodified code), apply the minimal fix (**GREEN**), and verify that re-introducing the single defective condition kills the build (`exit != 0`).

3. **Verification from repository root**

Set SRD_PDF to the verified local SRD 5.2.1 PDF. If it is unavailable report that check as blocked. The historical 23 ArchUnit tests are part of the JVM total. Recount all test results. Check logs for a failed guard rather than a compile or infrastructure error.

```bash
python3 .agents/skills/aetherion-dnd24-rules-core/scripts/validate_skill_pack.py .agents/skills
python3 -B .agents/skills/aetherion-kotlin-qa-verification/scripts/check_sheet_tables.py
(cd pilot-v2 && bash gradlew --no-daemon test check :server-app:distZip)
python3 -B pilot-v2/verification/spell-concentration.py "$SRD_PDF"
npm --prefix pilot-v2/client-i18n run check
npm --prefix pilot-v2/mobile-shell run check
node --test ops/pilot-2.0/lan/*.test.mjs
(cd pilot-v2 && bash verification/check-distribution.sh)
(cd pilot-v2 && PILOT_PYTHON_UNZIP=1 bash verification/check-distribution.sh)
```

Check per-module XML, physical-device vs emulated runs, real model vs fixture, and each fresh-checkout release gate. Isolate every mutation. Retain the baseline, exact diff, matching failed assertion and successful clean replay.
