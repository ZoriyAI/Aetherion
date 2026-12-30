package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class FightingStyleCampaignTest : CampaignPartyFixture() {
    private var witnessing = true
    override val gm = StoryPort { role, context ->
        when {
            role == StoryRole.ADVANCEMENT -> """{"event":1}"""
            witnessing && role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            witnessing && role == StoryRole.GM ->
                trialJson.writeValueAsString(SceneOffer("SCENE", "Открыли ворота.", "Гавань свободна."))
            else -> super.gm.propose(role, context)
        }
    }

    private fun start(basis: ClassBasis, style: FightingStyle? = null) {
        send(CampaignVerb.CREATE, group.copy(heroes = listOf(group.heroes.first().copy(basis = basis))))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, characterInput(basis).copy(fightingStyle = style))
    }

    private fun grow(input: Map<String, Any>) = send(CampaignVerb.GROWTH, input)
    private fun choose(style: FightingStyle) = grow(mapOf("decision" to "FIXED", "fightingStyle" to style))
    private fun style(view: Map<String, Any?>) = trialJson.valueToTree<JsonNode>(view).at("/sheet/fightingStyle").textValue()

    @Test
    fun fighterChangesStyleThroughCommandsAndReopensWithEffectiveViewOnly() {
        start(ClassBasis.FIGHTER, FightingStyle.DEFENSE)
        assertEquals("DEFENSE", style(run()))
        assertEquals(19, saved().actor().armorClass)
        say("Открою ворота для беженцев.")
        grow(mapOf("decision" to "REVIEW"))
        val old = saved()
        val command = cmd(CampaignVerb.GROWTH, mapOf("decision" to "FIXED", "fightingStyle" to "GREAT_WEAPON_FIGHTING"))
        val view = choose(FightingStyle.GREAT_WEAPON_FIGHTING)
        assertEquals(view, run(command))
        assertEquals(view, run())
        val next = saved()
        assertEquals("GREAT_WEAPON_FIGHTING", style(view))
        assertEquals(old.base.sheets, next.base.sheets)
        assertEquals(FightingStyle.DEFENSE, next.base.sheets.getValue("p1").fightingStyle)
        assertEquals(18, next.actor().armorClass)
        assertEquals(old.actor().maxHp - old.actor().currentHp, next.actor().maxHp - next.actor().currentHp)
    }

    @Test
    fun paladinCanChooseDefenseAtSecondLevel() = secondLevelChoice(ClassBasis.PALADIN)

    @Test
    fun rangerCanChooseDefenseAtSecondLevel() = secondLevelChoice(ClassBasis.RANGER)

    private fun secondLevelChoice(basis: ClassBasis) {
        start(basis)
        val before = saved()
        say("Освобожу путь в гавань.")
        grow(mapOf("decision" to "REVIEW"))
        val view = choose(FightingStyle.DEFENSE)
        assertEquals("DEFENSE", style(view))
        assertEquals(view, run())
        assertEquals(before.actor().armorClass + 1, saved().actor().armorClass)
        assertEquals(null, saved().base.sheets.getValue("p1").fightingStyle)
    }

    @Test
    fun legacyCommandsKeepStyleAbsentAndGiveNoImplicitBonus() {
        start(ClassBasis.FIGHTER)
        val before = saved().actor().armorClass
        say("Открою гавань.")
        grow(mapOf("decision" to "REVIEW"))
        val view = grow(mapOf("decision" to "FIXED"))
        val state = saved()
        assertEquals(before, state.actor().armorClass)
        assertFalse(trialJson.valueToTree<JsonNode>(view).path("sheet").has("fightingStyle"))
        assertFalse(trialJson.valueToTree<JsonNode>(state.growth?.gains?.get("p1")).has("fightingStyle"))
        assertEquals(view, run())
    }

    @Test
    fun malformedChoicesAndReviewCannotCommitOrConsumeARoll() {
        start(ClassBasis.FIGHTER)
        say("Открою гавань.")
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) {
            grow(mapOf("decision" to "REVIEW", "fightingStyle" to "DEFENSE"))
        }
        assertEquals(before, saved())
        grow(mapOf("decision" to "REVIEW"))
        val snapshot = saved()
        for (bad in listOf("null", "\"\"", "1", "\"ARCHERY\"", "true")) {
            val input = trialJson.readTree("""{"decision":"ROLL","fightingStyle":$bad}""")
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.GROWTH, input) }
            assertEquals(snapshot, saved())
            assertTrue(faces.isEmpty())
        }
    }

    @Test
    fun rolledGrowthCanRetainTheOriginalStyleWithoutAddingAReceiptChoice() {
        start(ClassBasis.FIGHTER, FightingStyle.DEFENSE)
        say("Открою гавань.")
        grow(mapOf("decision" to "REVIEW"))
        val before = saved()
        faces.add(4)
        val view = grow(mapOf("decision" to "ROLL"))
        assertEquals("DEFENSE", style(view))
        assertEquals(before.actor().armorClass, saved().actor().armorClass)
        assertEquals(4, saved().growth?.gains?.get("p1")?.face)
        assertEquals(null, saved().growth?.gains?.get("p1")?.fightingStyle)
        assertEquals(view, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun anotherClassCannotChooseAStyleOnGrowth() {
        start(ClassBasis.BARD)
        say("Открою гавань.")
        grow(mapOf("decision" to "REVIEW"))
        val snapshot = saved()
        assertThrows(IllegalArgumentException::class.java) { choose(FightingStyle.DEFENSE) }
        assertEquals(snapshot, saved())
    }
}
