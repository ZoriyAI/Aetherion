package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows

/** Every command/read reopens the real SQLite store, catalog and TurnDispatcher. */
internal open class CampaignSneakFixture : CampaignPartyFixture() {
    protected val modelCalls = mutableListOf<StoryRole>()
    override val gm = StoryPort { role, context ->
        modelCalls.add(role)
        super.gm.propose(role, context)
    }

    protected fun openParty(
        basis: ClassBasis = ClassBasis.ROGUE,
        weapon: String = "weapon:dagger",
        ally: Boolean = true,
    ): Map<String, Any?> {
        val members = draft(2).heroes.map { it.copy(basis = if (it.seat == "p1") basis else ClassBasis.FIGHTER) }
        send(CampaignVerb.CREATE, Company("p1", group.premise, members))
        send(CampaignVerb.ACCEPT)
        val input = characterInput(basis).copy(strength = 10, dexterity = 10, armor = null, shield = false)
        send(CampaignVerb.SHEET, trialJson.valueToTree<ObjectNode>(input).put("weapon", weapon).put("weaponAbility", "DEX"))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, sheet.copy(strength = 10, dexterity = 10))
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        invite()
        reveal("p2")
        faces.addAll(if (ally) listOf(20, 10, 1) else listOf(20, 1))
        send(CampaignVerb.CONFIRM, if (ally) mapOf("join" to true, "speed" to 30) else mapOf("join" to false))
        return reveal("p1")
    }

    protected fun battle(view: Map<String, Any?>) = view.getValue("battle") as Map<*, *>

    protected fun legal(view: Map<String, Any?>) = battle(view)["legal"] as List<*>

    protected fun positions(view: Map<String, Any?>) = (battle(view)["members"] as List<*>)
        .map { it as Map<*, *> }.associate { it["id"] to listOf(it["x"], it["y"]) }

    protected fun order(key: String) = send(CampaignVerb.BATTLE, mapOf("order" to key))

    protected fun attack(rolls: List<Int> = listOf(12, 1, 2)): Map<String, Any?> {
        faces.addAll(rolls)
        return order("WEAPON:resident:opening")
    }

    protected fun assertPending(view: Map<String, Any?>, critical: Boolean = false, opportunity: Boolean = false) {
        val panel = battle(view)
        assertEquals(true, panel["hit"])
        assertNull(panel["damage"], "The confirmed hit must wait for the owner's damage choice")
        assertEquals(listOf("SNEAK_ATTACK", "SKIP_SNEAK"), legal(view))
        val target = (panel["members"] as List<*>).map { it as Map<*, *> }
            .single { it["id"] == "resident:opening" }["name"]
        assertEquals(mapOf("target" to target, "dice" to 1, "critical" to critical, "opportunity" to opportunity), panel["sneak"])
        assertFalse(panel["canAct"] as Boolean)
        assertFalse(panel["canMove"] as Boolean)
    }

    protected fun payload(): String {
        var result: String? = null
        useStore { result = requireNotNull(it.load(base)).payload }
        return requireNotNull(result)
    }

    protected fun sides() = requireNotNull(saved().party).decisions.last().rolls.map { it.sides }

    protected fun npcHp() = saved().residents.memories.getValue(ResidentKey.OPENING).health.hp

    protected fun reject(verb: CampaignVerb, input: Any) = reject(cmd(verb, input))

    protected fun reject(command: CampaignCommand) {
        val view = run()
        val before = payload()
        val queue = faces.toList()
        val calls = modelCalls.toList()
        assertThrows(IllegalArgumentException::class.java) { run(command) }
        assertEquals(before, payload())
        assertEquals(queue, faces.toList())
        assertEquals(calls, modelCalls)
        assertEquals(view, run())
        saved()
    }

    protected fun enemyTurn() {
        order("END_TURN")
        reveal("p2")
        order("END_TURN")
        assertEquals("resident:opening", battle(run())["acting"])
    }
}
