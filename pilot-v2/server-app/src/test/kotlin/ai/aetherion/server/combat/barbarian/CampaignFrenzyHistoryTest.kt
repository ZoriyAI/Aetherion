package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Old duel decisions cannot arm new damage, even if their later successful attack is recorded after upgrade. */
internal class CampaignFrenzyHistoryTest : CampaignFrenzyFixture() {
    @Test
    fun legacyDeclarationDoesNotArmAPostUpgradeExtraAttackAndKeepsTheExactPrefix() {
        prepareFrenzy()
        advanceFrenzyToFifth()
        strikeBattle()
        frenzyEngine { engine, game ->
            val sheet = game.sheet(engine.armorTable)
            val prefix = oldDuelPrefix(hit = false)
            val old = requireNotNull(game.battle).copy(decisions = prefix)
            assertOldFrenzySnapshot(game.copy(battle = old))
            val before = engine.resume(sheet, old)
            assertEquals(0, before.view["damage"])
            assertFalse(before.view.containsKey("frenzyDice"))
            faces.addAll(listOf(1, 12))
            val after = engine.act(sheet, old, BattleOrder.STRIKE)
            assertEquals(4, after.view["damage"])
            assertFalse(after.view.containsKey("frenzyDice"))
            assertEquals(2, after.journal.firstHitFrom)
            assertEquals(prefix, after.journal.decisions.take(2))
            assertEquals(after, engine.resume(sheet, reload(after.journal)))
            assertTrue(faces.isEmpty())
        }
    }

    @Test
    fun oldSuccessReplaysWithoutInventedD6AndBadOldTapesFailRepeatedlyWithoutLiveDice() {
        prepareFrenzy()
        strikeBattle()
        frenzyEngine { engine, game ->
            val sheet = game.sheet(engine.armorTable)
            val old = requireNotNull(game.battle).copy(decisions = oldDuelPrefix(hit = true))
            val expected = trialJson.writeValueAsString(old)
            assertOldFrenzySnapshot(game.copy(battle = old))
            assertEquals(4, engine.resume(sheet, reload(old)).view["damage"])
            val hit = old.decisions.last()
            val bad = listOf(hit.rolls.dropLast(1), hit.rolls + ThrownFace(6, 1), listOf(ThrownFace(20, 1), ThrownFace(6, 2)))
            repeat(2) {
                bad.forEach { rolls ->
                    assertThrows(IllegalArgumentException::class.java) {
                        engine.resume(sheet, old.copy(decisions = old.decisions.dropLast(1) + hit.copy(rolls = rolls)))
                    }
                }
            }
            assertEquals(expected, trialJson.writeValueAsString(old))
            assertTrue(faces.isEmpty())
        }
    }

    @Test
    fun currentDuelRequiresEveryD6AndRejectsDowngradeOrInvalidBoundary() {
        prepareFrenzy()
        strikeBattle()
        order("RAGE")
        hit("RECKLESS_STRIKE", listOf(1, 12, 1, 2), 7, listOf(20, 20, 6, 6))
        frenzyEngine { engine, game ->
            val sheet = game.sheet(engine.armorTable)
            val log = requireNotNull(game.battle)
            val last = log.decisions.last()
            assertThrows(IllegalArgumentException::class.java) {
                engine.resume(sheet, log.copy(decisions = log.decisions.dropLast(1) + last.copy(rolls = last.rolls.dropLast(1))))
            }
            assertThrows(IllegalArgumentException::class.java) { engine.resume(sheet, log.copy(firstHitFrom = null)) }
            assertThrows(IllegalArgumentException::class.java) { log.copy(firstHitFrom = -1) }
            assertThrows(IllegalArgumentException::class.java) { log.copy(firstHitFrom = log.decisions.size) }
            assertEquals(0, log.firstHitFrom)
            assertEquals(engine.resume(sheet, log), engine.resume(sheet, reload(log)))
            assertTrue(faces.isEmpty())
        }
    }

    private fun oldDuelPrefix(hit: Boolean) = listOf(
        BattleDecision(BattleOrder.RAGE, emptyList()),
        BattleDecision(BattleOrder.RECKLESS_STRIKE, listOf(ThrownFace(20, 1), ThrownFace(20, if (hit) 12 else 2))),
    )

    private fun reload(log: BattleJournal): BattleJournal = trialJson.readValue(trialJson.writeValueAsBytes(log), BattleJournal::class.java)
}
