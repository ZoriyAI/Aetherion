package ai.aetherion.server

import ai.aetherion.rules.Pool
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRebukeFlowHandoffTest : CampaignPartyFixture() {
    private val spell = CampaignSpell.valueOf("HELLISH_REBUKE").id

    private fun prepareTable() {
        val people = group.heroes.map { if (it.seat == "p1") it.copy(basis = ClassBasis.WARLOCK) else it }
        send(CampaignVerb.CREATE, group.copy(heroes = people))
        send(CampaignVerb.ACCEPT)
        val input = characterInput(ClassBasis.WARLOCK).copy(armor = null, shield = false, charisma = 16)
        val selected = trialJson.valueToTree<ObjectNode>(input)
        selected.putArray("spells").add(spell)
        send(CampaignVerb.SHEET, selected)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, sheet)
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        invite()
        reveal("p2")
        faces.addAll(listOf(1, 2, 20))
        join()
    }

    private fun waiting(): Map<String, Any?> {
        prepareTable()
        faces.add(19)
        val hidden = npc("STRIKE:p1")
        assertEquals(setOf("phase", "revision", "seat"), hidden.keys)
        assertEquals("p1", hidden["seat"])
        assertEquals(hidden, run())
        val visible = reveal("p1")
        val battle = visible["battle"] as Map<*, *>
        assertEquals(true, battle["reaction"])
        assertEquals("p1", battle["next"])
        assertEquals(mapOf("attacker" to "resident:opening", "damage" to 1, "dc" to 13), battle["rebuke"])
        return visible
    }

    @Test
    fun injuredHeroAloneRevealsAndExplicitlyAcceptsAfterPhoneHandoffWithoutDoubleSpending() {
        val paused = waiting()
        val before = saved()
        val input = mapOf("spell" to spell, "accept" to true)
        val operation = cmd(CampaignVerb.REACT, input)
        faces.addAll(listOf(20, 1, 2))
        val result = send(CampaignVerb.REACT, input)
        val battle = result["battle"] as Map<*, *>
        assertEquals(false, battle["reaction"])
        assertEquals(
            mapOf("target" to "resident:opening", "dc" to 13, "success" to true, "automaticFailure" to false, "damage" to 1),
            battle["rebukeResult"],
        )
        val after = saved()
        assertEquals(before.actors.getValue("p2"), after.actors.getValue("p2"))
        assertEquals(before.actors.getValue("p1").currentHp, after.actors.getValue("p1").currentHp)
        assertEquals(1, after.actors.getValue("p1").slots.single().used)
        assertEquals(0, after.actors.getValue("p1").resources.single { it.pool == Pool.REACTION }.left)
        assertEquals("HELLISH_REBUKE", requireNotNull(after.party).decisions.last().key)
        assertEquals(result, run(operation))
        assertEquals(result, run())
        assertEquals(after, saved())
        assertTrue(paused.containsKey("battle"))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun ordinaryOpportunityAnswerSpeechAndForgedSpellFieldsCannotSpendThePendingReaction() {
        val paused = waiting()
        val before = saved()
        val valid = mapOf("spell" to spell, "accept" to true)
        val rejected = listOf(
            mapOf("accept" to true),
            mapOf("accept" to false),
            valid + ("accept" to "true"),
            valid + ("accept" to 1),
            valid + ("spell" to "spell:eldritch-blast"),
            valid + ("target" to "p2"),
            valid + ("damage" to 99),
            valid + ("weapon" to true),
        )
        rejected.forEach { input ->
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REACT, input) }
            assertEquals(paused, run())
            assertEquals(before, saved())
        }
        assertThrows(IllegalArgumentException::class.java) { say("Отвечаю огнём") }
        assertEquals(before, saved())
        val declined = send(CampaignVerb.REACT, mapOf("spell" to spell, "accept" to false))
        assertEquals(before.actors, saved().actors)
        assertEquals(false, (declined["battle"] as Map<*, *>)["reaction"])
        assertEquals("DECLINE_REBUKE", requireNotNull(saved().party).decisions.last().key)
        assertEquals(declined, run())
        assertTrue(faces.isEmpty())
    }
}
