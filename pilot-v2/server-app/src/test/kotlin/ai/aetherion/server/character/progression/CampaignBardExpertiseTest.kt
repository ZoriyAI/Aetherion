package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignBardExpertiseTest : CampaignPartyFixture() {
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

    private fun grow(choice: String) = send(CampaignVerb.GROWTH, mapOf("decision" to choice))

    @Test
    fun bardChoosesExpertiseWithoutChangingTheRecordedDuel() {
        assemble(1, cast = true)
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT"))
        npc("ACCEPT")
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        npc("TRUCE")
        grow("REVIEW")
        grow("FIXED")
        val options = ((run()["growth"] as Map<*, *>)["expertiseOptions"] as List<*>).map { it as String }
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.GROWTH, mapOf("decision" to "EXPERTISE", "skills" to listOf(options.first(), options.first())))
        }
        val command = cmd(CampaignVerb.GROWTH, mapOf("decision" to "EXPERTISE", "skills" to options.take(2)))
        val result = run(command)
        revision++
        assertEquals(result, run(command))
        val after = saved()
        assertEquals(options.take(2), after.growth?.gains?.get("p1")?.bardExpertise?.map { it.name })
        assertEquals(null, after.replayContext().growth?.gains?.get("p1")?.bardExpertise)
        assertEquals(setOf("p1"), after.growth?.prior)
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.GROWTH, mapOf("decision" to "EXPERTISE", "skills" to options.take(2)))
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun choosingExpertiseAfterADuelKeepsTheEarlierSkillSnapshot() {
        assemble(1, cast = true)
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
        val options = ((run()["growth"] as Map<*, *>)["expertiseOptions"] as List<*>).map { it as String }
        send(CampaignVerb.GROWTH, mapOf("decision" to "EXPERTISE", "skills" to options.take(2)))
        val after = saved()
        assertEquals(setOf("p1"), after.growth?.priorSkills?.keys)
        assertEquals(null, after.replayContext().growth?.gains?.get("p1")?.bardExpertise)
        assertEquals(options.take(2), after.growth?.gains?.get("p1")?.bardExpertise?.map { it.name })
        assertTrue(faces.isEmpty())
    }
}
