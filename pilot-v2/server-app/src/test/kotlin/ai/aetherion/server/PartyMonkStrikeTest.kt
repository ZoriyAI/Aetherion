package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

internal class PartyMonkStrikeTest : CampaignMonkStrikeFixture() {
    @Test
    fun firstFlurryAndFollowCanHitTheSameTargetWithOnlyOnePayment() {
        prepareStrikes()
        strikeBattle(second = true)
        val first = hit("FLURRY_DEX_DIE:resident:opening", listOf(12, 1), 3, listOf(20, 6))
        assertEquals(1, battle(first)["flurryRemaining"])
        assertEquals(1, left(Pool.ACTION, first))
        assertEquals(0, left(Pool.BONUS_ACTION, first))
        assertEquals(1, left(Pool.FOCUS, first))
        assertEquals(first, run())
        val after = hit("FOLLOW_STR_FIXED:resident:opening", listOf(12), 2, listOf(20))
        assertFalse(battle(after).containsKey("flurryRemaining"))
        assertEquals(1, left(Pool.FOCUS, after))
        assertEquals(0, saved().residents.memories.getValue(ResidentKey.OPENING).health.hp)
        assertEquals(4, saved().residents.memories.getValue(ResidentKey.SECOND).health.hp)
        assertRejected(mapOf("order" to "FOLLOW_DEX_DIE:resident:second"))
    }

    @Test
    fun followMayChangeAdjacentTargetAndDoesNotRequireTheOrdinaryAction() {
        prepareStrikes()
        strikeBattle(second = true)
        order("DISENGAGE")
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "FLURRY_STR_DIE:resident:opening"))
        val first = hit("FLURRY_STR_DIE:resident:opening", listOf(12, 1), 2, listOf(20, 6))
        assertRetryAndStale(command, first)
        assertEquals(0, left(Pool.ACTION, first))
        val after = hit("FOLLOW_DEX_FIXED:resident:second", listOf(12), 3, listOf(20))
        assertEquals(2, saved().residents.memories.getValue(ResidentKey.OPENING).health.hp)
        assertEquals(1, saved().residents.memories.getValue(ResidentKey.SECOND).health.hp)
        assertEquals(1, left(Pool.FOCUS, after))
        assertFalse(battle(after).containsKey("flurryRemaining"))
    }

    @Test
    fun targetDeathDoesNotAutoRollOrLoseTheSeparateAttackOnAnotherTarget() {
        prepareStrikes()
        strikeBattle(second = true)
        val first = hit("FLURRY_DEX_DIE:resident:opening", listOf(12, 6), 8, listOf(20, 6))
        assertEquals(1, battle(first)["flurryRemaining"])
        assertFalse("FOLLOW_DEX_DIE:resident:opening" in legal(first))
        assertTrue("FOLLOW_DEX_DIE:resident:second" in legal(first))
        assertEquals(4, saved().residents.memories.getValue(ResidentKey.SECOND).health.hp)
        val after = hit("FOLLOW_DEX_DIE:resident:second", listOf(12, 1), 3, listOf(20, 6))
        assertFalse(battle(after).containsKey("flurryRemaining"))
        assertEquals(1, left(Pool.FOCUS, after))
    }

    @Test
    fun bonusAndOrdinaryDexterityOptionsRemainIndependentInGroupCombat() {
        prepareStrikes(veteran = false)
        strikeBattle(second = true)
        hit("BONUS_STR_DIE:resident:opening", listOf(12, 1), 2, listOf(20, 6))
        assertEquals(1, left(Pool.ACTION))
        assertEquals(0, left(Pool.BONUS_ACTION))
        hit("ART_DEX_FIXED:resident:second", listOf(12), 3, listOf(20))
        assertFalse(battle().containsKey("flurryRemaining"))
        assertRejected(mapOf("order" to "FLURRY_STR_FIXED:resident:opening"))
    }
}

internal class PartyMonkStrikeOwnershipTest : CampaignMonkStrikeFixture() {
    @Test
    fun remainingStrikeCannotPassToAnotherHeroAndExpiresWhenItsOwnerEndsTurn() {
        prepareStrikes(party = true)
        strikeBattle(party = true)
        val ally = saved().actors.getValue("p2")
        miss("FLURRY_DEX_FIXED:resident:opening")
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.BATTLE, mapOf("order" to "FOLLOW_STR_FIXED:resident:opening")).copy(seat = "p2"))
        }
        assertEquals(before, saved())
        assertEquals(ally, saved().actors.getValue("p2"))
        order("END_TURN")
        val next = reveal("p2")
        assertFalse(battle(next).containsKey("flurryRemaining"))
        listOf("ART_DEX_DIE", "BONUS_STR_FIXED", "FLURRY_STR_FIXED", "FOLLOW_STR_FIXED").forEach {
            assertRejected(mapOf("order" to "$it:resident:opening"))
        }
        order("END_TURN")
        assertFalse(battle().containsKey("flurryRemaining"))
        val saved = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { npc("FLURRY_STR_FIXED:p1") }
        assertEquals(saved, saved())
        npc("END_TURN")
        val returned = reveal("p1")
        assertFalse(battle(returned).containsKey("flurryRemaining"))
        assertRejected(mapOf("order" to "FOLLOW_STR_FIXED:resident:opening"))
        assertEquals(1, left(Pool.FOCUS))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun persistedFlurryReplaysExactDiceAndRejectsForgedOwnerFollowAndRolls() {
        prepareStrikes(party = true)
        strikeBattle(party = true)
        val first = hit("FLURRY_DEX_DIE:resident:opening", listOf(12, 1), 3, listOf(20, 6))
        withParty { engine, game, before ->
            val log = trialJson.readValue(trialJson.writeValueAsBytes(before.journal), PartyJournal::class.java)
            val restored = engine.group.resume(game, log)
            assertEquals(before.frame, restored.frame)
            assertEquals(before.actors, restored.actors)
            assertEquals(before.legal, restored.legal)
            assertEquals(1, restored.view(game)["flurryRemaining"])
            val step = log.decisions.last()
            val prefix = log.decisions.dropLast(1)
            val invalid = listOf(
                step.copy(owner = "p2"),
                step.copy(key = "FOLLOW_DEX_DIE:resident:opening"),
                step.copy(rolls = listOf(ThrownFace(20, 12), ThrownFace(4, 1))),
                step.copy(key = "FLURRY_DEX_DIE:p2"),
            )
            invalid.forEach {
                assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, log.copy(decisions = prefix + it)) }
            }
            assertThrows(IllegalArgumentException::class.java) {
                engine.group.resume(game, log.copy(decisions = log.decisions + step))
            }
        }
        assertEquals(first, run())
        assertEquals(1, left(Pool.FOCUS))
        assertTrue(faces.isEmpty())
    }
}

internal class PartyMonkStrikeReactionTest : CampaignMonkStrikeFixture() {
    @Test
    fun groupOpportunityAcceptsExplicitMartialChoiceAndPreservesBothActions() {
        prepareStrikes()
        strikeBattle(npcFirst = true, second = true)
        val paused = npc("RETREAT:p1")
        assertTrue("ACCEPT_ART_DEX_DIE" in legal(paused))
        val input = mapOf("accept" to true, "martial" to "ACCEPT_ART_DEX_DIE")
        listOf(
            input + ("weapon" to false),
            input + ("twoHands" to false),
            input + ("mastery" to "TOPPLE"),
            input + ("accept" to false),
            input + ("martial" to "FLURRY_DEX_DIE:resident:opening"),
        ).forEach { rejectReaction(it) }
        val command = cmd(CampaignVerb.REACT, input)
        faces.addAll(listOf(12, 1))
        val after = send(CampaignVerb.REACT, input)
        assertEquals(3, battle(after)["damage"])
        assertEquals(listOf(20, 6), sides())
        assertEquals(0, left(Pool.REACTION, after))
        assertEquals(1, left(Pool.ACTION, after))
        assertEquals(1, left(Pool.BONUS_ACTION, after))
        assertEquals(2, left(Pool.FOCUS, after))
        assertFalse(battle(after).containsKey("flurryRemaining"))
        assertEquals(after, run(command))
        assertEquals(after, run())
        assertTrue(faces.isEmpty())
    }
}

internal class PartyMonkStrikeChoiceTest : CampaignMonkStrikeFixture() {
    @ParameterizedTest
    @CsvSource("STR_FIXED,false,2", "STR_DIE,true,2", "DEX_FIXED,false,3", "DEX_DIE,true,3")
    fun eachBonusChoiceRollsItsSelectedDamageAndKeepsTheOrdinaryAction(key: String, die: Boolean, damage: Int) {
        prepareStrikes(veteran = false)
        strikeBattle(second = true)
        hit("BONUS_$key:resident:opening", if (die) listOf(12, 1) else listOf(12), damage, if (die) listOf(20, 6) else listOf(20))
        assertEquals(1, left(Pool.ACTION))
        assertEquals(0, left(Pool.BONUS_ACTION))
    }

    @ParameterizedTest
    @CsvSource("STR_FIXED,false,2", "STR_DIE,true,2", "DEX_FIXED,false,3", "DEX_DIE,true,3")
    fun eachFlurryAndFollowChoiceRollsIndependentlyAndPaysOnlyOnce(key: String, die: Boolean, damage: Int) {
        prepareStrikes()
        strikeBattle(second = true)
        val rolls = if (die) listOf(12, 1) else listOf(12)
        val sides = if (die) listOf(20, 6) else listOf(20)
        val first = hit("FLURRY_$key:resident:opening", rolls, damage, sides)
        assertEquals(1, battle(first)["flurryRemaining"])
        assertEquals(1, left(Pool.FOCUS))
        hit("FOLLOW_$key:resident:second", rolls, damage, sides)
        assertFalse(battle().containsKey("flurryRemaining"))
        assertEquals(1, left(Pool.FOCUS))
        assertEquals(0, left(Pool.BONUS_ACTION))
        assertEquals(1, left(Pool.ACTION))
    }
}

internal class PartyMonkStrikeEquipmentTest : CampaignMonkStrikeFixture() {
    @Test
    fun holdingANonMonkWeaponDisablesMartialArtsWithoutDisablingFixedStrengthFlurry() {
        prepareStrikes(weapon = "weapon:longsword")
        strikeBattle(second = true)
        assertFalse(legal().any { it.toString().startsWith("ART_") || it.toString().startsWith("BONUS_") })
        assertRejected(mapOf("order" to "FLURRY_DEX_DIE:resident:opening"))
        hit("FLURRY_STR_FIXED:resident:opening", listOf(12), 2, listOf(20))
        assertTrue("FOLLOW_STR_FIXED:resident:second" in legal())
    }

    @Test
    fun shieldDisablesMartialArtsWithoutInventingAnArmorPenaltyForFixedStrengthFlurry() {
        prepareStrikes(shield = true)
        strikeBattle(second = true)
        assertFalse(legal().any { it.toString().startsWith("ART_") || it.toString().startsWith("BONUS_") })
        assertRejected(mapOf("order" to "BONUS_DEX_FIXED:resident:opening"))
        hit("FLURRY_STR_FIXED:resident:opening", listOf(12), 2, listOf(20))
        assertTrue("FOLLOW_STR_FIXED:resident:second" in legal())
        assertFalse("FOLLOW_STR_DIE:resident:second" in legal())
    }
}
