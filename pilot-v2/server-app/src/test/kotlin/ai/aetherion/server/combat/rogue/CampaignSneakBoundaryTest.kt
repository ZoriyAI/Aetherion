package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSneakBoundaryTest : CampaignSneakFixture() {
    @Test
    fun pendingSneakRejectsForgedChoiceFieldsAndUnrelatedActionsBeforeAnyRollOrMutation() {
        openParty()
        assertPending(attack())
        val forged = listOf(
            mapOf("order" to "sneak_attack"),
            mapOf("order" to "SNEAK_ATTACK:resident:opening"),
            mapOf("order" to "SNEAK_ATTACK "),
            mapOf("order" to "SKIP_SNEAK", "damage" to 99),
            mapOf("order" to "SNEAK_ATTACK", "dice" to 99),
            mapOf("order" to "SNEAK_ATTACK", "target" to "resident:second"),
            mapOf("order" to "SNEAK_ATTACK", "critical" to true),
            mapOf("order" to "SNEAK_ATTACK", "opportunity" to true),
        )
        forged.forEach { reject(CampaignVerb.BATTLE, it) }
        listOf("END_TURN", "WEAPON:resident:opening", "RETREAT:resident:opening").forEach {
            reject(CampaignVerb.BATTLE, mapOf("order" to it))
        }
        reject(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true))
        reject(CampaignVerb.NPC_STEP, emptyMap<String, String>())
        reject(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertPending(run())
        assertEquals(3, battle(order("SNEAK_ATTACK"))["damage"])
        assertTrue(faces.isEmpty())
    }

    @Test
    fun wrongSeatAndStaleRevisionCannotResolveThePendingOwnerChoice() {
        openParty()
        assertPending(attack())
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "SNEAK_ATTACK"))
        reject(command.copy(seat = "p2"))
        val before = payload()
        assertThrows(StorageFailure.Conflict::class.java) {
            run(command.copy(operation = "ffffffffffffffffffffffffffffffff", expected = revision - 1))
        }
        assertEquals(before, payload())
        assertEquals(listOf(1, 2), faces.toList())
        assertPending(run())
    }

    @Test
    fun noSneakChoiceExistsBeforeAttackOrAfterAMiss() {
        val ready = openParty()
        assertFalse(battle(ready).containsKey("sneak"))
        reject(CampaignVerb.BATTLE, mapOf("order" to "SNEAK_ATTACK"))
        reject(CampaignVerb.BATTLE, mapOf("order" to "SKIP_SNEAK"))
        val missed = attack(listOf(1))
        assertEquals(false, battle(missed)["hit"])
        assertEquals(0, battle(missed)["damage"])
        assertFalse(battle(missed).containsKey("sneak"))
        assertFalse("SNEAK_ATTACK" in legal(missed))
        assertEquals(listOf(20), sides())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun allyOutsideTheEncounterCannotGrantSneakWithoutAdvantage() {
        openParty(ally = false)
        val result = attack(listOf(12, 1))
        assertEquals(1, battle(result)["damage"])
        assertFalse(battle(result).containsKey("sneak"))
        assertEquals(listOf(20, 4), sides())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun fighterCannotClaimRogueSneakEvenWithDaggerAndAdjacentAlly() {
        openParty(basis = ClassBasis.FIGHTER)
        val result = attack(listOf(12, 1))
        assertEquals(1, battle(result)["damage"])
        assertFalse(battle(result).containsKey("sneak"))
        reject(CampaignVerb.BATTLE, mapOf("order" to "SNEAK_ATTACK"))
        assertTrue(faces.isEmpty())
    }
}
