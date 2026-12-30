package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSneakChoiceTest : CampaignSneakFixture() {
    @Test
    fun confirmedDaggerHitPausesBeforeDamageAndReopensWithoutNewRollsOrModelCalls() {
        openParty()
        val hp = npcHp()
        val attackCommand = cmd(CampaignVerb.BATTLE, mapOf("order" to "WEAPON:resident:opening"))
        val pending = attack()
        assertPending(pending)
        assertEquals(hp, npcHp())
        assertEquals(listOf(20), sides())
        assertEquals(listOf(1, 2), faces.toList())
        val calls = modelCalls.toList()
        val stored = payload()
        assertEquals(pending, run(attackCommand))
        assertEquals(pending, run())
        assertEquals(stored, payload())
        val continued = send(CampaignVerb.CONTINUE)
        assertPending(continued)
        assertEquals(pending + ("revision" to revision), continued)
        assertEquals(continued, run())
        assertEquals(listOf(1, 2), faces.toList())
        assertEquals(calls, modelCalls)
        saved()
    }

    @Test
    fun acceptingSneakAddsD6OnceAndExactRetryKeepsTheCommittedDamage() {
        openParty()
        val hp = npcHp()
        assertPending(attack())
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "SNEAK_ATTACK"))
        val result = order("SNEAK_ATTACK")
        assertEquals(3, battle(result)["damage"])
        assertEquals(hp - 3, npcHp())
        assertEquals(listOf(4, 6), sides())
        assertFalse(battle(result).containsKey("sneak"))
        assertTrue(faces.isEmpty())
        val stored = payload()
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertEquals(stored, payload())
        reject(CampaignVerb.BATTLE, mapOf("order" to "SNEAK_ATTACK"))
        assertThrows(StorageFailure.Conflict::class.java) {
            run(command.copy(input = trialJson.valueToTree(mapOf("order" to "SKIP_SNEAK"))))
        }
        assertEquals(stored, payload())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun decliningSneakRollsOnlyTheDaggerAndResumesOrdinaryTurnChoices() {
        openParty()
        val hp = npcHp()
        assertPending(attack(listOf(12, 1)))
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "SKIP_SNEAK"))
        val result = order("SKIP_SNEAK")
        assertEquals(1, battle(result)["damage"])
        assertEquals(hp - 1, npcHp())
        assertEquals(listOf(4), sides())
        assertFalse(battle(result).containsKey("sneak"))
        assertTrue("END_TURN" in legal(result))
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertTrue(faces.isEmpty())
        reject(CampaignVerb.BATTLE, mapOf("order" to "SKIP_SNEAK"))
    }

    @Test
    fun criticalChoiceAdvertisesBaseD6AndDoublesBothWeaponAndSneakDice() {
        openParty()
        assertPending(attack(listOf(20, 1, 1, 1, 1)), critical = true)
        assertEquals(listOf(1, 1, 1, 1), faces.toList())
        val result = order("SNEAK_ATTACK")
        assertEquals(4, battle(result)["damage"])
        assertEquals(listOf(4, 4, 6, 6), sides())
        assertEquals(0, npcHp())
        assertEquals(result, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun decliningCriticalSneakStillDoublesOnlyTheWeaponDice() {
        openParty()
        assertPending(attack(listOf(20, 1, 1)), critical = true)
        val result = order("SKIP_SNEAK")
        assertEquals(2, battle(result)["damage"])
        assertEquals(listOf(4, 4), sides())
        assertFalse(battle(result).containsKey("sneak"))
        assertTrue(faces.isEmpty())
    }
}
