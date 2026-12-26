# Required Negative & Mutation Tests Map (`T-01..T-08`)

Names below are proposed acceptance cases. They are not a list of existing test classes. Map each case to the current branch before claiming coverage.

| Task | Target Test Class | Mandatory Negative / Mutation Kill Scenario |
|---|---|---|
| `T-01` | `CampaignSessionIntegrationTest` | Stale `expected` revision returns `409 Conflict`; double-spend mutation rejected |
| `T-02` | `WorldDraftLifecycleTest` | Attempting to auto-commit unconfirmed `WorldDraft` is rejected |
| `T-03` | `RuleClarifyLoopTest` | `NarrationKind.RULE` must NOT drop the player's turn or spend action |
| `T-04` | `mobile-shell` protocol + e2e | Attempting to leak Seat A's whisper into Seat B's projection fails test |
| `T-05` | `LongRestDnd2024Test` | Mutating Long Rest to restore 50% Hit Dice (2014 bug) or allow premature finish fails test |
| `T-06` | `Level1HeroCreationTest` | Silent partial hero creation (missing proficiencies/Origin Feat) is rejected |
| `T-07` | `WeaponMastery8Test` | Unproficient mastery, double `Nick`, and `Push` on `Huge` creature are all rejected |
| `T-08` | `SpellsWave1Test` | 2nd slot spell in same turn rejected; `Light`/`Bless` execute cleanly without `damage!!` NPE |

## Real starting points at dev.13

- T-01 through T-03 use CampaignControlTest, CharacterSheetCheckTest and ops/pilot-2.0/lan/verify-campaign.mjs. Drop the revision comparison, accept a wrong seat or let an unconfirmed proposal mutate the journal. A safe replay of the exact last operation must still succeed.
- T-04 uses mobile-shell/test/campaign.test.mjs and the LAN suite. Try leaking the prior public panel during handoff. Private whisper isolation requires a real nonempty private path first.
- T-05 and T-06 use LongRestTest, LongRestResourcesTest, LongRestInterruptionTest, LongRestTrialTest, CharacterSheetTest, CharacterSheetInputTest, CharacterSheetCheckTest and HeroArmorTest. Test the shield with no training and negative DEX in medium armor.
- T-07 and T-08 remain targets. Do not substitute catalog counts for execution. Include both a legal trigger and the rejected counterexample.

Each mutation must fail the relevant assertion. A syntax error, missing test, timeout or broken dependency is inconclusive.
