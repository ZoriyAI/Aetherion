package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** Retains dev.20.29's independent damage boundary while adding first-hit semantics to an old party. */
internal class PartyFrenzyHistoryTest : CampaignFrenzyFixture() {
    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun oldDeclarationAndNewHitStraddleOnlyTheFirstHitBoundaryWithoutArmingFrenzy(revisedDamage: Boolean) {
        prepareFrenzy(party = true)
        advanceFrenzyToFifth()
        strikeBattle(party = true)
        frenzyEngine { engine, game ->
            val prefix = oldPartyPrefix(hit = false)
            val old = requireNotNull(game.party).copy(decisions = prefix, revisedDamageFrom = if (revisedDamage) 0 else null)
            assertOldFrenzySnapshot(game.copy(party = old))
            val before = engine.group.resume(game, reload(old))
            assertEquals(0, before.frame.damage)
            faces.addAll(listOf(1, 12))
            val after = engine.group.act(game, before, "STRIKE:resident:opening")
            assertEquals(4, after.frame.damage)
            assertFalse(after.view(game).containsKey("frenzyDice"))
            assertEquals(2, after.journal.firstHitFrom)
            assertEquals(if (revisedDamage) 0 else 2, after.journal.revisedDamageFrom)
            assertEquals(prefix, after.journal.decisions.take(2))
            val resumed = engine.group.resume(game, reload(after.journal))
            assertEquals(after.frame, resumed.frame)
            assertEquals(after.actors, resumed.actors)
            assertEquals(after.view(game), resumed.view(game))
            assertTrue(faces.isEmpty())
        }
    }

    @Test
    fun legacySuccessAndIndependentDamagePolicyRetainTheOldRollsAndRejectBadTapes() {
        prepareFrenzy(party = true)
        strikeBattle(party = true)
        frenzyEngine { engine, game ->
            val old = requireNotNull(game.party).copy(decisions = oldPartyPrefix(hit = true), revisedDamageFrom = 0)
            val expected = trialJson.writeValueAsString(old)
            assertOldFrenzySnapshot(game.copy(party = old))
            val before = engine.group.resume(game, reload(old))
            assertEquals(4, before.frame.damage)
            assertFalse(before.view(game).containsKey("frenzyDice"))
            val hit = old.decisions.last()
            val bad = listOf(hit.rolls.dropLast(1), hit.rolls + ThrownFace(6, 1), listOf(ThrownFace(20, 1), ThrownFace(6, 2)))
            repeat(2) {
                bad.forEach { rolls ->
                    assertThrows(IllegalArgumentException::class.java) {
                        engine.group.resume(game, old.copy(decisions = old.decisions.dropLast(1) + hit.copy(rolls = rolls)))
                    }
                }
            }
            assertEquals(expected, trialJson.writeValueAsString(old))
            assertTrue(faces.isEmpty())
        }
    }

    @Test
    fun currentPartyRequiresAllD6AndRejectsDowngradeOrOutOfRangeBoundary() {
        prepareFrenzy(party = true)
        strikeBattle(party = true)
        order("RAGE")
        hit("RECKLESS_STRIKE:resident:opening", listOf(1, 12, 1, 2), 7, listOf(20, 20, 6, 6))
        frenzyEngine { engine, game ->
            val log = requireNotNull(game.party)
            val last = log.decisions.last()
            assertThrows(IllegalArgumentException::class.java) {
                engine.group.resume(game, log.copy(decisions = log.decisions.dropLast(1) + last.copy(rolls = last.rolls.dropLast(1))))
            }
            assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, log.copy(firstHitFrom = null)) }
            assertThrows(IllegalArgumentException::class.java) { log.copy(firstHitFrom = -1) }
            assertThrows(IllegalArgumentException::class.java) { log.copy(firstHitFrom = log.decisions.size) }
            assertEquals(0, log.firstHitFrom)
            assertEquals(0, log.revisedDamageFrom)
            assertEquals(engine.group.resume(game, log).frame, engine.group.resume(game, reload(log)).frame)
            assertTrue(faces.isEmpty())
        }
    }

    private fun oldPartyPrefix(hit: Boolean) = listOf(
        PartyDecision("p1", "RAGE", emptyList()),
        PartyDecision("p1", "RECKLESS_STRIKE:resident:opening", listOf(ThrownFace(20, 1), ThrownFace(20, if (hit) 12 else 2))),
    )

    private fun reload(log: PartyJournal): PartyJournal = trialJson.readValue(trialJson.writeValueAsBytes(log), PartyJournal::class.java)
}
