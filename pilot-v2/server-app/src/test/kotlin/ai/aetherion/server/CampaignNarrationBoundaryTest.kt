package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignNarrationBoundaryTest : AccountReviewFixture() {
    @Test
    fun aResidentCannotForceTheSpeakerToBlockAnExit() {
        assemble(2)
        val speaker = saved().base.story.group.heroes.first().character
        repair("Свидетель вздрагивает, но $speaker стоит в дверях, и уйти некуда.")
    }

    @Test
    fun anotherHeroDoesNotGetMovedInTheSecondHalfOfASentence() {
        assemble(2)
        val other = saved().base.story.group.heroes.last().character
        repair("The witness looks up, but $other blocks the exit.")
    }

    @Test
    fun agreementStillBelongsToTheOtherPlayerAfterAConjunction() {
        assemble(2)
        val other = saved().base.story.group.heroes.last().character
        repair("Свидетель молчит, но $other соглашается уйти.")
    }

    @Test
    fun aNamedPlayerCannotBeMadeToAcceptAnOffer() {
        assemble(2)
        val other = saved().base.story.group.heroes.last().character
        repair("The witness waits, but $other quietly accepts the offer.")
    }

    @Test
    fun askingWhetherACompanionAgreesDoesNotSettleTheDecision() {
        assemble(2)
        val other = saved().base.story.group.heroes.last().character
        val words = "Свидетель согласен, а $other соглашается уйти?"
        firstOffer = SceneOffer("SCENE", words, "Свидетель ждёт ответа.")
        assertEquals(words, (say(cue)["answer"] as Narration).reply)
        assertEquals(1, requests.count { it.first == "GM" })
    }

    @Test
    fun aResidentMayOfferAnOptionWithoutRequiringAnAction() {
        assemble(2)
        val other = saved().base.story.group.heroes.last().character
        val words = "Мне пора, но $other может зайти позже."
        firstOffer = SceneOffer("SCENE", words, "Сторож приоткрывает ворота.")
        assertEquals(words, (say("Когда вернуться?")["answer"] as Narration).reply)
        assertEquals(1, requests.count { it.first == "GM" })
    }

    @Test
    fun longReplyIsRewrittenBeforeSavingTheOnlyExchange() {
        assemble(2)
        val rejected = "я".repeat(706)
        firstOffer = SceneOffer("SCENE", rejected, "Пропущенное событие.")
        val answer = say(cue)["answer"] as Narration
        assertEquals("Кивок.", answer.reply)
        assertEquals("REPLY_LIMIT", requests.last().second.path("narrationIssue").asText())
        assertEquals(2, requests.count { it.first == "GM" })
        assertFalse(requests.last().second.toString().contains(rejected))
        assertEquals(answer, saved().base.story.history.single().gm)
    }

    @Test
    fun exactlySixHundredCharactersNeedNoRewrite() {
        assemble(1)
        val full = "ю".repeat(600)
        firstOffer = SceneOffer("SCENE", full, full)
        assertEquals(full, (say(cue)["answer"] as Narration).development)
        assertEquals(1, requests.count { it.first == "GM" })
    }

    @Test
    fun twoOversizedConsequencesKeepTheOriginalSaveIntact() {
        assemble(2)
        val before = saved()
        scene = "я".repeat(601)
        firstOffer = SceneOffer("SCENE", "Кивок.", scene)
        assertThrows(StorageFailure.Unavailable::class.java) { say(cue) }
        assertEquals("DEVELOPMENT_LIMIT", requests.last().second.path("narrationIssue").asText())
        assertEquals(2, requests.count { it.first == "GM" })
        assertEquals(before, saved())
    }

    private fun repair(unauthorized: String) {
        firstOffer = SceneOffer("SCENE", unauthorized, "Свидетель заперт.")
        scene = "Свидетель поднимает взгляд."
        assertEquals(scene, (say("Жду его ответа.")["answer"] as Narration).development)
        assertEquals(2, requests.count { it.first == "GM" })
        assertTrue(requests.last().second.path("worldResponseOnly").asBoolean())
        assertEquals("HERO_ACTION", requests.last().second.path("narrationIssue").asText())
        assertFalse(saved().base.story.history.toString().contains("Свидетель заперт"))
    }
}
