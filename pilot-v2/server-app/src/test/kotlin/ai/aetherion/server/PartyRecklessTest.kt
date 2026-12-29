package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

internal class PartyRecklessTest : CampaignRecklessFixture() {
    @ParameterizedTest
    @CsvSource("STRIKE,false,0", "WEAPON,true,8", "WEAPON_2H,true,10")
    fun targetedStrengthOrdersKeepTargetAndGripAndReplayExactly(kind: String, armed: Boolean, damageDie: Int) {
        prepareReckless(party = true, weapon = if (armed) "weapon:longsword" else null)
        strikeBattle(party = true)
        val key = "RECKLESS_$kind:resident:opening"
        assertTrue(key in legal())
        val ally = saved().actors.getValue("p2")
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to key))
        val rolls = listOf(1, 12) + if (armed) listOf(1) else emptyList()
        val dice = listOf(20, 20) + if (armed) listOf(damageDie) else emptyList()
        val after = hit(key, rolls, 2, dice)
        assertEquals(true, battle(after)["reckless"])
        assertEquals("RECKLESS_ATTACK", after["actionTerm"])
        assertEquals(0, left(Pool.ACTION, after))
        assertEquals(1, left(Pool.BONUS_ACTION, after))
        assertEquals(1, left(Pool.REACTION, after))
        assertEquals(ally, saved().actors.getValue("p2"))
        assertRetryAndStale(command, after)
        assertRejected(mapOf("order" to key))
        assertRecklessReplay(kind)
        assertTrue(faces.isEmpty())
    }

    private fun assertRecklessReplay(kind: String) {
        withParty { engine, game, before ->
            val log = trialJson.readValue(trialJson.writeValueAsBytes(before.journal), PartyJournal::class.java)
            val restored = engine.group.resume(game, log)
            assertEquals(before.frame, restored.frame)
            assertEquals(before.actors, restored.actors)
            assertEquals(before.legal, restored.legal)
            assertEquals(true, restored.view(game)["reckless"])
            val step = log.decisions.last()
            val forged = listOf(
                step.copy(owner = "p2"),
                step.copy(key = "RECKLESS_$kind:p2"),
                step.copy(rolls = step.rolls.drop(1)),
            )
            forged.forEach {
                assertThrows(IllegalArgumentException::class.java) {
                    engine.group.resume(game, log.copy(decisions = log.decisions.dropLast(1) + it))
                }
            }
        }
    }

    @Test
    fun effectStaysPersonalAcrossHandoffAndExpiresAtTheBarbariansNextTurn() {
        prepareReckless(party = true)
        strikeBattle(party = true)
        hit("RECKLESS_STRIKE:resident:opening", listOf(1, 12), 2, listOf(20, 20))
        order("END_TURN")
        val allyTurn = reveal("p2")
        assertFalse(battle(allyTurn).containsKey("reckless"))
        assertFalse(legal(allyTurn).any { it.toString().startsWith("RECKLESS_") })
        order("END_TURN")
        faces.addAll(listOf(1, 19))
        val counter = npc("STRIKE:p1")
        assertEquals(true, battle(counter)["hit"])
        assertEquals(listOf(20, 20), sides())
        assertFalse(battle(counter).containsKey("reckless"))
        assertEquals(counter, run())
        npc("END_TURN")
        val returned = reveal("p1")
        assertFalse(battle(returned).containsKey("reckless"))
        assertTrue("RECKLESS_STRIKE:resident:opening" in legal(returned))
        miss("STRIKE:resident:opening")
        assertRejected(mapOf("order" to "RECKLESS_STRIKE:resident:opening"))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun recklessSapKeepsWeaponMasteryAndCancelsItsTargetsDisadvantageWithEnemyAdvantage() {
        prepareReckless(party = true, weapon = "weapon:longsword", mastery = true)
        strikeBattle(party = true)
        val key = "RECKLESS_SAP:resident:opening"
        assertTrue("SAP:resident:opening" in legal())
        assertTrue(key in legal())
        val after = hit(key, listOf(1, 12, 1), 2, listOf(20, 20, 8))
        val effect = (battle(after)["effects"] as List<*>).single() as Map<*, *>
        assertEquals("SAP", effect["mastery"])
        assertEquals("p1", effect["source"])
        assertEquals("resident:opening", effect["target"])
        assertEquals(true, battle(after)["reckless"])
        order("END_TURN")
        reveal("p2")
        order("END_TURN")
        faces.add(12)
        val counter = npc("STRIKE:p1")
        assertEquals(listOf(20), sides())
        assertEquals(emptyList<Any>(), battle(counter)["effects"])
        assertEquals(counter, run())
        assertTrue(faces.isEmpty())
    }

    @ParameterizedTest
    @CsvSource("BARBARIAN,false", "FIGHTER,true")
    fun unavailableClassFeatureRejectsTargetedOrdersAtomically(basis: ClassBasis, veteran: Boolean) {
        prepareReckless(party = true, basis = basis, veteran = veteran, weapon = "weapon:longsword")
        strikeBattle(party = true)
        assertFalse(legal().any { it.toString().startsWith("RECKLESS_") })
        listOf("STRIKE", "WEAPON", "WEAPON_2H", "SAP").forEach {
            assertRejected(mapOf("order" to "RECKLESS_$it:resident:opening"))
        }
    }

    @Test
    fun forgedTargetAndNonAttackPrefixesRejectWithoutDiceStateOrModelChanges() {
        prepareReckless(party = true)
        strikeBattle(party = true)
        listOf(
            "RECKLESS_STRIKE:p2",
            "RECKLESS_STRIKE:resident:second",
            "RECKLESS_STRIKE",
            "RECKLESS_SAP:resident:opening",
            "RECKLESS_END_TURN",
            "RECKLESS_ACCEPT",
            "RECKLESS_RECKLESS_STRIKE:resident:opening",
        ).forEach { assertRejected(mapOf("order" to it)) }
        assertTrue(faces.isEmpty())
    }
}
