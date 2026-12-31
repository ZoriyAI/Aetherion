package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A world's selected language controls only text; the six activity keys still own pace and direction. */
internal class LocalTravelLanguageTest : LocalRoadFixture() {
    @Test
    fun englishLegsReceiptsRefusalAndReturnKeepExactSecondsInBothTheAnswerAndChronicle() {
        send(CampaignVerb.CREATE, group.copy(heroes = group.heroes.take(1), worldTerms = WorldTerms("EN", emptyMap())))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, cash())
        feet = "300"
        intent = "WALK_FAST"
        say("We walk slowly to the next place")
        val before = saved()
        assertEquals("FAST", before.walkView()["pace"].toString())
        vote()
        val arrived = saved()
        assertTrue(requireNotNull(arrived.base.answer).reply.contains("The journey took 0 min 45 sec. Pace: fast."))
        assertEquals(arrived.base.answer, arrived.base.story.history.last().gm)
        intent = "RETURN_SLOW"
        destination = FIRST_PLACE
        say("Return quickly")
        send(CampaignVerb.CANCEL)
        assertEquals("The party stayed here. Time did not change.", saved().base.answer?.reply)
        say("Return quickly")
        vote()
        val returned = saved()
        assertTrue(requireNotNull(returned.base.answer).reply.contains("The journey took 1 min 30 sec. Pace: slow."))
        assertEquals("The party returned to a familiar place.", returned.base.answer?.development)
        assertEquals(2L, returned.minute)
        assertEquals(15, returned.journey?.secondsCarry)
        assertEquals(before.actors, returned.actors)
    }

    @Test
    fun wholeMinuteRussianReceiptsKeepTheirExistingOpeningAndDescribeTheTypedPace() {
        fundedSolo()
        feet = "600"
        depart()
        vote()
        assertTrue(requireNotNull(saved().base.answer).reply.startsWith("Рынок. Путь занял 2 мин."))
        intent = "RETURN_FAST"
        destination = FIRST_PLACE
        say("Назад")
        vote()
        val returned = saved()
        assertTrue(requireNotNull(returned.base.answer).reply.startsWith("Мост. Путь занял 1 мин. 30 сек."))
        assertEquals("Группа вернулась в знакомое место.", returned.base.answer?.development)
        assertEquals(returned.base.answer, returned.base.story.history.last().gm)
    }
}
