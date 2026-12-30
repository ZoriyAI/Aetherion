package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal open class LocalRoadFixture : PurchaseFixture() {
    protected var intent = "WALK"
    protected var destination = ""
    protected var feet = "600"
    protected var generations = 0
    protected var messages = mutableListOf<String>()

    override val gm = StoryPort { role, context ->
        val request = trialJson.readTree(context)
        when {
            role == StoryRole.ARCHITECT && request.path("localPassage").asBoolean() -> {
                generations++
                messages += context
                trialJson.writeValueAsString(
                    mapOf(
                        "place" to "Рынок", "person" to "Ива", "need" to "Вернуть рассыпанную кладь",
                        "opening" to "Ива у перил.", "feet" to feet, "secondPerson" to "Лада",
                        "secondNeed" to "Продать клинок", "thirdPerson" to "", "thirdNeed" to "",
                    ),
                )
            }
            role == StoryRole.ACTIVITY && intent != "BUY" -> {
                messages += context
                trialJson.writeValueAsString(mapOf("kind" to intent, "reply" to destination))
            }
            role == StoryRole.GM -> {
                messages += context
                trialJson.writeValueAsString(SceneOffer(topic, "", ""))
            }
            else -> super.gm.propose(role, context)
        }
    }

    protected fun depart() = say("Пойдём на рынок")
    protected fun renderAid() = say("Помогаю собрать зелёный свёрток")
    protected fun vote() = send(CampaignVerb.CONFIRM)
    protected fun fundedSolo() {
        send(CampaignVerb.CREATE, group.copy(heroes = group.heroes.take(1)))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, cash())
    }
}

internal class CampaignJourneyTest : LocalRoadFixture() {
    @Test
    fun secondPlayerCanDeclineAfterRestartWithNoTimeOrSceneChange() {
        assemble()
        val before = saved()
        val proposal = depart()
        assertEquals(2, (proposal["activity"] as Map<*, *>)["minutes"])
        val op = cmd(CampaignVerb.CONFIRM)
        assertEquals(vote(), run(op))
        val disclosed = reveal("p2")
        assertNull(disclosed["pending"])
        assertEquals("Мост", saved().base.story.world.place)
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONFIRM, mapOf("feet" to 5))) }
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.PASS, mapOf("next" to "p1"))) }
        send(CampaignVerb.CANCEL)
        reveal("p1")
        assertEquals(before.base.story, saved().base.story)
        assertEquals(before.minute, saved().minute)
        assertNull(run()["activity"])
    }

    @Test
    fun everySeatMustConsentBeforeTheClockAndPlaceAdvanceOnce() {
        assemble(4, starter = "p3")
        depart()
        vote()
        for (seat in listOf("p1", "p2", "p4")) {
            reveal(seat)
            assertEquals(0L, saved().minute)
            vote()
        }
        reveal("p3")
        assertEquals(2L, saved().minute)
        assertEquals("Рынок", saved().base.story.world.place)
        assertFalse(run()["people"].toString().contains("Дина"))
        assertEquals(1, generations)
    }

    @Test
    fun witnessIsTheBeneficiaryAndNotEverybodyInTheAreaOrThePreviousScene() {
        fundedSolo()
        depart()
        vote()
        intent = "AID_OPENING"
        assertEquals("Ива", (renderAid()["activity"] as Map<*, *>)["person"])
        val confirm = cmd(CampaignVerb.CONFIRM)
        assertEquals(vote(), run(confirm))
        send(CampaignVerb.CONTINUE)
        topic = "ASK_OPENING"
        assertTrue("свёрток" in ask("Ива, что я для тебя сделал?"))
        topic = "ASK_SECOND"
        assertFalse("свёрток" in ask("Лада, ты видела мою помощь?"))
        assertFalse("свёрток" in messages.last())
        assertEquals(5000L, run()["purseCp"])
        intent = "RETURN"
        destination = "place:opening"
        say("Возвращаюсь на мост")
        vote()
        assertEquals("Группа вернулась в знакомое место.", saved().base.answer?.development)
        assertEquals(4L, saved().minute)
        assertEquals("Дина", saved().base.story.world.person)
        topic = "ASK_OPENING"
        assertFalse("свёрток" in ask("Дина, ты видела мою помощь?"))
        assertFalse("свёрток" in messages.last())
        assertEquals(1, generations)
    }

    @Test
    fun acceptedAidRaisesPlaceScopedStandingAndSurvivesReloadForFutureQuestions() {
        fundedSolo()
        intent = "AID_OPENING"
        renderAid()
        vote()

        val afterAid = saved()
        assertEquals(1, afterAid.journey?.deeds?.count { it.place == FIRST_PLACE && it.recipient == ResidentKey.OPENING })

        topic = "ASK_OPENING"
        val answer = ask("Дина, что ты теперь обо мне думаешь?")
        assertTrue("Доверие Дина выросло после помощи: 1." in answer, answer)
        assertEquals(afterAid.journey, saved().journey)
    }

    @Test
    fun privateDeedCannotShiftPublicEvidenceOrResurfaceInRecall() {
        fundedSolo()
        intent = "AID_OPENING"
        renderAid()
        vote()
        val game = saved()
        val story = game.base.story
        val shared = (1..8).map {
            Exchange(HeroLine("p1", MoveKind.FREE, null, "Реплика $it"), Narration(NarrationKind.SCENE, "Ответ $it", "Дальше"))
        }
        val after = game.copy(base = game.base.copy(story = story.copy(history = story.history + shared)))
        val question = HeroLine("p1", MoveKind.QUESTION, null, "Как мы начинали?")
        val context = CampaignContinuity.context(after, question)
        assertEquals(8, context["publicHistorySize"])
        val evidence = context["evidence"] as List<*>
        assertEquals(listOf(2, 3), evidence.map { (it as PublicStoryEvidence).position })
        assertFalse("свёрток" in trialJson.writeValueAsString(context))
        assertEquals(shared, after.withPublicHistory().base.story.history)
    }

    @Test
    fun malformedDistanceExhaustsOneCorrectionWithNoCommit() {
        fundedSolo()
        val before = saved()
        feet = "300.0"
        assertThrows(StorageFailure.Unavailable::class.java) { depart() }
        assertEquals(2, generations)
        assertTrue("validationError" in messages.last())
        assertEquals(before, saved())
    }
}

internal class JourneyBoundaryTest : LocalRoadFixture() {
    @Test
    fun sameLocalSeatIsTwoSellersAndBothAreRememberedAfterWalkingBack() {
        fundedSolo()
        intent = "BUY"
        offer()
        send(CampaignVerb.CONFIRM, confirmation())
        intent = "WALK"
        depart()
        vote()
        intent = "BUY"
        offer()
        send(CampaignVerb.CONFIRM, confirmation())
        intent = "RETURN"
        destination = FIRST_PLACE
        say("Возвращаюсь к мосту.")
        vote()
        val state = saved()
        val trades = requireNotNull(state.market).purchases
        assertEquals(2, trades.map { state.sellerId(it) }.distinct().size)
        intent = "BUY"
        assertThrows(StorageFailure.Unavailable::class.java) { offer() }
        assertEquals(state, saved())
        assertEquals(4600L, run()["purseCp"])
        topic = "RECEIPT:weapon:dagger"
        val response = ask("У кого я покупал кинжалы?")
        assertTrue("Дина" in response && "Ива" in response)
    }

    @Test
    fun namedObserverCannotBeReplacedByModelOrBySendingAPriceOrPersonInTheConfirmation() {
        fundedSolo()
        intent = "AID_OPENING"
        val ambiguous = say("Помогаю собрать вещи. Лев, это ваше?")
        assertNull(ambiguous["activity"])
        send(CampaignVerb.CANCEL)
        say("Дина, помогаю собрать вашу кладь.")
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONFIRM, mapOf("person" to "Лев"))) }
        assertEquals(before, saved())
        vote()
        topic = "ASK_OPENING"
        val after = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { ask("Лев, ты видел мою помощь?") }
        assertEquals(after, saved())
        topic = "ASK_SECOND"
        assertFalse("кладь" in ask("Лев, ты видел мою помощь?"))
        assertFalse("кладь" in messages.last())
    }

    @Test
    fun refusalAndUnknownReverseEdgeChangeNeitherTimeNorKnowledge() {
        fundedSolo()
        intent = "AID_OPENING"
        renderAid()
        send(CampaignVerb.CANCEL)
        assertTrue(saved().journey?.deeds.orEmpty().isEmpty())
        intent = "WALK"
        depart()
        vote()
        val before = saved()
        intent = "RETURN"
        destination = "place:" + "f".repeat(32)
        assertThrows(StorageFailure.Unavailable::class.java) { say("Попробую иной путь") }
        assertEquals(before, saved())
        assertEquals(1, generations)
        assertEquals(2L, run()["minute"])
    }
}
