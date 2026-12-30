package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignWizardScholarTest : CampaignPartyFixture() {
    private var publicScene = false

    override val gm = StoryPort { role, context ->
        when {
            role == StoryRole.ADVANCEMENT -> """{"event":1}"""
            role == StoryRole.ACTIVITY && publicScene -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            role == StoryRole.GM && publicScene ->
                trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Мост открыт.", "Путь открыт жителям."))
            else -> super.gm.propose(role, context)
        }
    }

    private fun wizard() {
        val hero = group.heroes.first().copy(basis = ClassBasis.WIZARD)
        send(CampaignVerb.CREATE, Company("p1", group.premise, listOf(hero)))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, characterInput(ClassBasis.WIZARD).copy(armor = null, shield = false))
    }

    private fun grow(decision: String) = send(CampaignVerb.GROWTH, mapOf("decision" to decision))
    private fun choose(skill: String) = send(CampaignVerb.GROWTH, mapOf("decision" to "SCHOLAR", "skill" to skill))

    @Test
    fun scholarRequiresAnAlreadyProficientAcademicSkillAndAppliesExpertiseOnce() {
        wizard()
        publicScene = true
        say("Открываем мост.")
        grow("REVIEW")
        val view = grow("FIXED")["growth"] as Map<*, *>
        assertEquals(listOf("ARCANA", "HISTORY"), view["scholarOptions"])
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) { choose("MEDICINE") }
        assertThrows(IllegalArgumentException::class.java) { choose("INSIGHT") }
        assertThrows(IllegalArgumentException::class.java) { choose("NOT_A_SKILL") }
        assertEquals(before, saved())
        val command = cmd(CampaignVerb.GROWTH, mapOf("decision" to "SCHOLAR", "skill" to "ARCANA"))
        val result = run(command)
        revision++
        assertEquals(result, run(command))
        assertEquals("ARCANA", (result["growth"] as Map<*, *>)["scholarChosen"])
        val state = saved()
        val gain = requireNotNull(state.growth?.gains?.get("p1"))
        assertEquals(Skill.ARCANA, gain.scholar)
        val original = growthSheet(ClassBasis.WIZARD, gain.copy(scholar = null))
        val trained = growthSheet(ClassBasis.WIZARD, gain)
        assertEquals(original.proficiencyBonus, trained.skills().bonus(Skill.ARCANA) - original.skills().bonus(Skill.ARCANA))
        assertEquals(original.skills().bonus(Skill.HISTORY), trained.skills().bonus(Skill.HISTORY))
        assertThrows(IllegalArgumentException::class.java) { choose("HISTORY") }
        assertEquals(state, saved())
    }

    @Test
    fun choosingAfterEncounterPreservesItsEarlierSkillSnapshot() {
        wizard()
        publicScene = true
        say("Открываем мост.")
        grow("REVIEW")
        grow("FIXED")
        publicScene = false
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT"))
        npc("ACCEPT")
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        npc("TRUCE")
        choose("HISTORY")
        val state = saved()
        assertEquals(setOf("p1"), state.growth?.priorSkills?.keys)
        assertNull(state.replayContext().growth?.gains?.get("p1")?.scholar)
        assertEquals(Skill.HISTORY, state.growth?.gains?.get("p1")?.scholar)
    }
}
