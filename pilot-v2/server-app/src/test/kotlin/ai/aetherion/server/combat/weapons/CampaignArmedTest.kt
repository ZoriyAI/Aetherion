package ai.aetherion.server

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignArmedTest : CampaignRuntimeFixture() {
    private fun sheetWith(id: String, ability: String): ObjectNode {
        val scores = sheet.copy(strength = 10, dexterity = 14)
        return trialJson.valueToTree<ObjectNode>(scores).put("weapon", id).put("weaponAbility", ability)
    }

    private fun open() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
    }

    private fun begin(hero: Int, opponent: Int): Map<String, Any?> {
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(hero, opponent))
        return send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
    }

    private fun battle(view: Map<String, Any?>) = view["battle"] as Map<*, *>

    @Test
    fun noIneligibleItemOrForgedOwnerCanSpendOrAdvance() {
        open()
        val before = run()
        val invalid = listOf(
            sheetWith("weapon:greatsword", "STR"),
            sheetWith("weapon:longsword", "DEX"),
            sheetWith("weapon:dagger", "INT"),
            sheetWith("weapon:dagger", "DEX").put("owner", "p2"),
        )
        invalid.forEach { attempt ->
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, attempt) }
            assertEquals(before, run())
        }
        send(CampaignVerb.SHEET, sheet)
        val started = begin(19, 1)
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to "WEAPON")) }
        assertEquals(started, run())
    }

    @Test
    fun twoIdenticalWeaponsHaveDifferentOwnersAndStableInstances() {
        open()
        val input = sheetWith("weapon:dagger", "DEX")
        val first = send(CampaignVerb.SHEET, input)
        val instance = first["equippedWeapon"] as Map<*, *>
        assertEquals("weapon:dagger", instance["id"])
        assertEquals(listOf(mapOf("id" to "weapon:dagger", "finesse" to true, "versatile" to false)), first["weaponOptions"])
        assertEquals(first, run())
        val hidden = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("phase", "revision", "seat"), hidden.keys)
        who = "p2"
        assertNull(send(CampaignVerb.REVEAL)["equippedWeapon"])
        val second = send(CampaignVerb.SHEET, input)["equippedWeapon"] as Map<*, *>
        assertNotEquals(instance["instanceId"], second["instanceId"])
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        who = "p1"
        assertEquals(instance, send(CampaignVerb.REVEAL)["equippedWeapon"])
    }

    @Test
    fun sameResidentKeepsWoundsAfterTruceAndCannotRespawnAtZero() {
        open()
        send(CampaignVerb.SHEET, sheetWith("weapon:longsword", "STR"))
        begin(20, 1)
        action = "WEAPON"
        faces.addAll(listOf(12, 3))
        val proposed = say("Бью мечом")
        assertEquals(NarrationKind.ASK, (proposed["answer"] as Narration).kind)
        assertEquals(listOf(12, 3), faces.toList())
        val hit = send(CampaignVerb.BATTLE, mapOf("order" to "WEAPON"))
        assertEquals(3, battle(hit)["damage"])
        assertFalse(battle(hit)["ended"] as Boolean)
        assertEquals(hit, run())
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        action = "TRUCE"
        send(CampaignVerb.NPC_STEP)
        reply = "LONG"
        say("Сплю в безопасном месте")
        send(CampaignVerb.CONFIRM)
        completeLongRest()
        val next = begin(19, 2)
        assertTrue("STAND" in (battle(next)["legal"] as List<*>))
        send(CampaignVerb.BATTLE, mapOf("order" to "STAND"))
        faces.add(13)
        val end = send(CampaignVerb.BATTLE, mapOf("order" to "STRIKE"))
        assertEquals("NPC_DOWN", battle(end)["outcome"])
        assertThrows(ai.aetherion.domain.StorageFailure.Unavailable::class.java) { say("Вызываю того же противника") }
        assertEquals(end, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun weaponReactionReopensDoublesOnlyDiceAndInterruptsTheStepExactlyOnce() {
        open()
        send(CampaignVerb.SHEET, sheetWith("weapon:dagger", "DEX"))
        begin(1, 19)
        val pause = send(CampaignVerb.NPC_STEP)
        assertEquals(pause, run())
        assertTrue("ACCEPT_WEAPON" in (battle(pause)["legal"] as List<*>))
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.REACT, mapOf("weapon" to true, "accept" to false))
        }
        val answer = mapOf("weapon" to true, "accept" to true)
        val command = cmd(CampaignVerb.REACT, answer)
        faces.addAll(listOf(20, 1, 2))
        val result = send(CampaignVerb.REACT, answer)
        assertEquals(5, battle(result)["damage"])
        assertEquals(5, battle(result)["distance"])
        assertEquals("NPC_DOWN", battle(result)["outcome"])
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertThrows(StorageFailure.Conflict::class.java) { run(command.copy(input = trialJson.valueToTree(mapOf("accept" to false)))) }
        assertTrue(faces.isEmpty())
    }
}

internal class CampaignLegacyBattleTest : CampaignRuntimeFixture() {
    @Test
    fun legacyReactionCanBeReadWithoutRewritingAndMigratesOnlyOnDecision() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(1, 19))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val expected = send(CampaignVerb.NPC_STEP)
        val oldId = CampaignId("legacy")
        useStore { store ->
            val original = requireNotNull(store.load(base))
            val root = trialJson.readTree(original.payload) as ObjectNode
            root.remove(listOf("equipped", "residents", "prepared"))
            (root.required("battle") as ObjectNode).remove(listOf("residentHp", "opponent"))
            val legacy = original.copy(campaignId = oldId, engineVersion = "campaign-v2", payload = root.toString())
            store.transaction { it.save(legacy, null) }
        }
        assertEquals(expected, run(id = oldId))
        useStore { assertEquals("campaign-v2", it.load(oldId)?.engineVersion) }
        val decline = cmd(CampaignVerb.REACT, mapOf("accept" to false))
        val resumed = run(decline, oldId)
        assertEquals(10, (resumed["battle"] as Map<*, *>)["distance"])
        assertEquals(resumed, run(decline, oldId))
        useStore { assertEquals("campaign-v5", it.load(oldId)?.engineVersion) }
        assertEquals(expected, run())
        assertTrue(faces.isEmpty())
    }
}
