package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignVersatileDuelTest : CampaignVersatileFixture() {
    @Test
    fun ordinaryOneHandedCommandKeepsCatalogD8AndStrengthModifierAfterReopen() {
        equip()
        begin()
        verifyAttack("WEAPON", listOf(12, 8), listOf(20, 8), 11)
    }

    @Test
    fun explicitTwoHandedCommandUsesCatalogD10AndTheSameStrengthModifier() {
        equip()
        val ready = begin()
        assertTrue(listOf("WEAPON", "WEAPON_2H").all { it in legal(ready) })
        verifyAttack("WEAPON_2H", listOf(12, 10), listOf(20, 10), 13)
    }

    @Test
    fun criticalTwoHandedAttackDoublesD10ButAddsStrengthOnlyOnce() {
        equip()
        begin()
        verifyAttack("WEAPON_2H", listOf(20, 1, 9), listOf(20, 10, 10), 13)
    }

    @Test
    fun criticalLegacyOneHandedAttackStillDoublesD8Only() {
        equip()
        begin()
        verifyAttack("WEAPON", listOf(20, 1, 7), listOf(20, 8, 8), 11)
    }

    @Test
    fun gripBelongsToOneAttackAndDoesNotChangeTheEquippedInstance() {
        val weapon = equip(strength = 10)["equippedWeapon"]
        begin()
        faces.addAll(listOf(12, 1))
        val first = send(CampaignVerb.BATTLE, mapOf("order" to "WEAPON_2H"))
        assertEquals(1, battle(first)["damage"])
        assertFalse(battle(first)["canAct"] as Boolean)
        assertFalse("WEAPON_2H" in legal(first))
        assertEquals(listOf(20, 10), rollSides("WEAPON_2H"))
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        action = "END_TURN"
        val next = send(CampaignVerb.NPC_STEP)
        assertTrue("WEAPON_2H" in legal(next))
        faces.addAll(listOf(12, 1))
        val second = send(CampaignVerb.BATTLE, mapOf("order" to "WEAPON"))
        assertEquals(1, battle(second)["damage"])
        assertEquals(listOf(20, 8), rollSides("WEAPON"))
        assertEquals(weapon, second["equippedWeapon"])
        assertEquals(second, run())
        assertTrue(faces.isEmpty())
    }

    private fun verifyAttack(order: String, rolls: List<Int>, sides: List<Int>, damage: Int) {
        val input = mapOf("order" to order)
        val command = cmd(CampaignVerb.BATTLE, input)
        faces.addAll(rolls)
        val result = send(CampaignVerb.BATTLE, input)
        assertEquals(true, battle(result)["hit"])
        assertEquals(damage, battle(result)["damage"])
        assertEquals(rolls, battle(result)["dice"])
        assertEquals(sides, rollSides(order))
        val saved = payload()
        assertTrue(faces.isEmpty())
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertEquals(saved, payload())
        assertTrue(faces.isEmpty())
    }
}

/** Each inherited run closes SQLite and constructs a fresh catalog, store and dispatcher. */
internal open class CampaignVersatileFixture : CampaignRuntimeFixture() {
    protected fun equip(id: String = "weapon:longsword", shield: Boolean = false, strength: Int = 16): Map<String, Any?> {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        val input = trialJson.valueToTree<ObjectNode>(sheet.copy(strength = strength, shield = shield))
            .put("weapon", id).put("weaponAbility", "STR")
        return send(CampaignVerb.SHEET, input)
    }

    protected fun begin(hero: Int = 20, npc: Int = 1): Map<String, Any?> {
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(hero, npc))
        return send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
    }

    protected fun battle(view: Map<String, Any?>) = view.getValue("battle") as Map<*, *>

    protected fun legal(view: Map<String, Any?>) = battle(view)["legal"] as List<*>

    protected fun payload(): String {
        var saved: String? = null
        useStore { saved = requireNotNull(it.load(base)).payload }
        return requireNotNull(saved)
    }

    protected fun rollSides(order: String): List<Int> {
        val decision = trialJson.readTree(payload()).required("battle").required("decisions").last()
        assertEquals(order, decision.required("order").textValue())
        return decision.required("rolls").map { it.required("sides").intValue() }
    }

    protected fun reject(verb: CampaignVerb, input: Any) {
        val before = run()
        val saved = payload()
        val unspent = faces.toList()
        assertThrows(IllegalArgumentException::class.java) { send(verb, input) }
        assertEquals(saved, payload())
        assertEquals(unspent, faces.toList())
        assertEquals(before, run())
    }
}
