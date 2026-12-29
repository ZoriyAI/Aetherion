package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignUnresolvedSpeechTest : CampaignPartyFixture() {
    private val fiction = "Гвоздь выпадает, и доска падает в реку."
    private var scene = Narration(NarrationKind.RULE, fiction, "")
    private var check = false
    private var gmCalls = 0
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACCOUNT_REVIEW -> """{"scope":"PLAY"}"""
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            StoryRole.GM -> {
                gmCalls++
                trialJson.writeValueAsString(scene)
            }
            StoryRole.CHECK -> if (check) {
                """{"skill":"PERCEPTION","ability":"WIS","dc":"10","onSuccess":"Под мостом виден гвоздь.","onFailure":"Туман закрывает мост."}"""
            } else {
                super.gm.propose(role, context)
            }
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun unplannedRuleCannotAnnounceAnOutcomeAndPlayerCanClarifyAfterReload() {
        assemble()
        val before = saved()
        val pending = say("Осматриваю доску снизу.")
        assertNull(pending["plan"])
        assertFalse(fiction in trialJson.writeValueAsString(pending))
        assertEquals(pending, run())
        assertEquals(before.base.story.history, saved().base.story.history)
        assertEquals(before.actors, saved().actors)
        scene = Narration(NarrationKind.SCENE, "Доска сухая.", "Гвоздь на месте.")
        assertNull(say("Я только смотрю на гвоздь.")["pending"])
        assertEquals(scene, saved().base.story.history.single().gm)
    }

    @Test
    fun onlyTheRolledOutcomeCanBeShownAsHavingHappened() {
        assemble()
        check = true
        val pending = say("Пробую разглядеть в тумане шляпку гвоздя.")
        assertTrue(pending["plan"] is CampaignCheck)
        assertFalse(fiction in trialJson.writeValueAsString(pending))
        faces += 19
        send(CampaignVerb.ROLL)
        assertEquals("Под мостом виден гвоздь.", saved().base.story.history.single().gm.reply)
    }

    @Test
    fun aDisputedJointMoveAsksForTheSpeakersPartWithoutActingOrAnsweringForAnyone() {
        assemble()
        val before = saved()
        scene = Narration(NarrationKind.SCENE, "Герой 2 хватает канат и тянет.", "Канат натянут.")
        val answer = say("Герой 2, не жди. Перепрыгиваю через ручей.")
        assertEquals(2, gmCalls)
        assertEquals(NarrationKind.ASK, (answer["answer"] as Narration).kind)
        assertFalse("Канат натянут" in trialJson.writeValueAsString(answer))
        assertEquals(before.base.story.history, saved().base.story.history)
        assertEquals(before.actors, saved().actors)
        assertEquals(answer, run())
        scene = Narration(NarrationKind.SCENE, "На берегу сыро.", "На земле видны следы.")
        assertNull(say("Останавливаюсь у ручья.")["pending"])
        assertEquals(scene, saved().base.story.history.single().gm)
    }
}
