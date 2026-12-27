package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignThreadDecisionTest : CampaignPartyFixture() {
    private var proposal = NarrationKind.RULE
    private var proposals = 0
    private var voice = "На пристани шумит ветер."
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ARCHITECT) {
            super.gm.propose(role, context)
        } else {
            assertEquals(StoryRole.GM, role)
            val input = trialJson.readTree(context)
            assertEquals("CENTRAL", input.path("current").path("thread").textValue())
            assertEquals(false, listOf("group", "lastDecisions", "recent", "continuity").any { input.has(it) })
            proposals++
            val result = if (proposal == NarrationKind.SCENE) "Лоцман отошёл." else ""
            trialJson.writeValueAsString(Narration(proposal, voice, result))
        }
    }

    @Test
    fun namingOtherHeroesInAConfirmedChoiceDoesNotSpeakForThem() {
        assemble(count = 4, starter = "p4")
        val line = HeroLine(who, MoveKind.DECLINE, ThreadName.CENTRAL, "У меня свой план.")
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line))
        val before = saved()
        proposal = NarrationKind.SCENE
        voice = "ГЕРОИ\u0306   2 пошёл по своим делам."
        assertThrows(StorageFailure.Unavailable::class.java) { run(command) }
        assertEquals(before, saved())
        voice = "У ворот качается фонарь."
        run(command)
        revision++
        assertEquals(voice, saved().base.story.history.single().gm.reply)
    }

    @Test
    fun failingNarratorsCannotSuspendOrLoseConfirmedPersonalDecisions() {
        assemble(count = 4, starter = "p4")
        for (choice in listOf(MoveKind.DECLINE, MoveKind.FOLLOW)) {
            val line = HeroLine("p4", choice, ThreadName.CENTRAL, "Я отвечаю за себя.")
            val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line))
            val before = saved()
            for (wrong in listOf(NarrationKind.RULE, NarrationKind.ASK, NarrationKind.ANSWER)) {
                proposal = wrong
                assertThrows(StorageFailure.Unavailable::class.java) { run(command) }
                assertEquals(before, saved())
            }
            proposal = NarrationKind.SCENE
            val ok = run(command)
            revision++
            assertEquals(ok, run(command))
            val after = saved()
            assertEquals(mapOf("p4" to mapOf(ThreadName.CENTRAL to choice)), after.base.story.progress())
            assertNull(after.base.pending)
            assertEquals(before.actors, after.actors)
            assertEquals(before.minute, after.minute)
            assertEquals(before.base.story.history.size + 1, after.base.story.history.size)
        }
        assertEquals(8, proposals)
    }
}
