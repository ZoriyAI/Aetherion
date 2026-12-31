package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal abstract class CompanionSpeechFixture : CampaignPartyFixture() {
    protected val calls = mutableListOf<StoryRole>()
    protected var scope = "PLAY"
    protected var activity = ActivityOffer("NONE", "")
    protected var comparison = """{"kind":"NONE","first":"","second":""}"""
    override val gm = StoryPort { role, context ->
        calls += role
        when (role) {
            StoryRole.ACCOUNT_REVIEW -> {
                val request = trialJson.readTree(context)
                val fields = setOf("companion", "current", "scopeOnly")
                val expected = if (request.has("pendingWords")) fields + "pendingWords" else fields
                assertEquals(expected, request.fieldNames().asSequence().toSet())
                trialJson.writeValueAsString(mapOf("scope" to scope))
            }
            StoryRole.ACTIVITY -> if (trialJson.readTree(context).path("comparisonOnly").asBoolean()) {
                comparison
            } else {
                trialJson.writeValueAsString(activity)
            }
            StoryRole.GM -> trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Вода убывает.", "На стене видна отметина."))
            else -> super.gm.propose(role, context)
        }
    }
}

internal class CompanionSpeechTest : CompanionSpeechFixture() {
    @Test
    fun quotedRequestIsAStatementNotAnotherPlayersChoiceOrAnAchievement() {
        assemble(2)
        val before = saved()
        calls.clear()
        val words = "«Герой 2, подожди! Дай я сначала осмотрю щель у порога.»"
        val line = HeroLine(who, MoveKind.FREE, null, words)
        val speak = cmd(CampaignVerb.SPEAK, mapOf("line" to line, "confirmed" to true))
        val view = run(speak)
        revision++
        assertEquals(view, run(speak))
        assertTrue(calls.isEmpty(), calls.toString())
        val after = saved()
        val exchange = after.base.story.history.single()
        assertEquals(line, exchange.hero)
        assertEquals(NarrationKind.SCENE, exchange.gm.kind)
        assertTrue("Герой 2" in exchange.gm.reply)
        assertEquals("p1", after.base.active)
        assertEquals(before.actors, after.actors)
        assertEquals(before.growth, after.growth)
        assertEquals(listOf(PublicRemark(0, null, "p2")), after.remarks)
        val continuity = CampaignContinuity.project(after, line)
        assertEquals(listOf(line), continuity.fields["statementsOnly"])
        assertTrue(continuity.chain.isEmpty())
        assertTrue(after.withPublicHistory(omitRemarks = true).base.story.history.isEmpty())
        assertNull(after.base.pending)
        assertNull(after.base.plan)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(listOf(exchange), reveal("p2")["recent"])
        assertEquals(listOf(exchange), saved().base.story.history)
    }

    @Test
    fun quotationFromFourthSeatUsesExactAddressAndLeavesPlayerFreeToDisagree() {
        assemble(4, starter = "p4")
        calls.clear()
        val words = "“герой   2, shall we ask for help?”"
        say(words)
        assertEquals("p4", saved().base.active)
        assertTrue(calls.isEmpty(), calls.toString())
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        say("\"Герой 4, no. I'd rather cross the river.\"")
        assertTrue(calls.isEmpty(), calls.toString())
        assertEquals(listOf("p4", "p2"), saved().base.story.history.map { it.hero.seat })
        assertNull(saved().growth)
    }

    @Test
    fun dictationWithoutPunctuationCanAskForHelpWithoutMakingTheOtherHeroAct() {
        assemble(2)
        scope = "WORDS"
        for (words in listOf("Герой 2, тяни меня за запястье, тогда я смогу пролезть.", "Герой 2 помоги мне поднять сундук")) {
            calls.clear()
            say(words)
            assertEquals(listOf(StoryRole.ACCOUNT_REVIEW), calls)
            val game = saved()
            assertEquals("p2", game.remarks?.last()?.addressedTo)
            assertEquals(words, game.base.story.history.last().hero.words)
            assertNull(game.growth)
        }
    }

    @Test
    fun invalidClassificationCannotCommitOrChangeTheSeat() {
        assemble(2)
        val previous = saved()
        scope = "ACCEPT"
        assertThrows(ai.aetherion.domain.StorageFailure.Unavailable::class.java) { say("Герой 2, поможешь?") }
        assertEquals(previous, saved())
    }

    @Test
    fun anotherHeroCannotBeMadeToComplyAfterADash() {
        val line = HeroLine("p1", MoveKind.FREE, null, "Показываю порог.")
        val invented = Narration(NarrationKind.SCENE, "Доска трещит — Герой 2 упирается плечом в край порога.", "Щель расширилась.")
        val raw = trialJson.writeValueAsString(invented)
        val fixed = CampaignFreeVoice.checked(line, "{}", group, raw, gm, "{}")
        assertEquals(listOf(StoryRole.GM), calls)
        assertEquals("Вода убывает.", fixed.reply)
    }

    @Test
    fun actionOutsideQuotesSelfNpcPrefixAndMixedQuotesStillGoToDirector() {
        assemble(2)
        for (words in listOf(
            "«Герой 2, стой!» Поднимаю доску.",
            "«Герой 2, стой!» Я иду. «Жди!»",
            "«Герой 20, стой!»",
            "«Герой 1, стой!»",
            "«Дина, стой!»",
            "«Герой 2, стой!”",
            "Герой 2, посмотри. Я осматриваю замок.",
            "«Герой 2, »",
        )) {
            calls.clear()
            say(words)
            assertTrue(StoryRole.GM in calls, words)
        }
    }
}

internal class CompanionDictationTest : CompanionSpeechFixture() {
    @Test
    fun anAnswerToWhoCanBeAddressedToAPlayerAfterDictationAddsAFullStop() {
        assemble(3)
        activity = ActivityOffer("ASK", "Кого зовёте?")
        val original = say("Зову одного из спутников.")["pending"]
        assertTrue(original != null)
        calls.clear()
        scope = "WORDS"
        val words = "Герой 2. Попробуешь угадать, какое кольцо я загадала?"
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine(who, MoveKind.FREE, null, words)))
        val result = run(command)
        revision++
        assertEquals(result, run(command))
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW), calls)
        val game = saved()
        assertEquals("p2", game.remarks?.single()?.addressedTo)
        assertEquals("p1", game.base.active)
        assertEquals(words, game.base.story.history.single().hero.words)
        assertNull(game.base.pending)
        assertNull(game.growth)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        assertEquals("p2", saved().base.active)
        assertEquals(1, saved().base.story.history.size)
    }

    @Test
    fun aPeriodDoesNotTurnAnIndependentMoveIntoAnAgreement() {
        assemble(2)
        calls.clear()
        say("Герой 2. Я сам отодвигаю створку.")
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW, StoryRole.ACTIVITY, StoryRole.GM), calls)
        assertNull(saved().remarks)
    }
}

internal class CompanionIdentityTest : CampaignPartyFixture() {
    @Test
    fun noRecipientIsInferredFromCollidingNamesAndNoOtherSeatCanBeSubstitutedOnRestore() {
        assemble(3)
        val line = HeroLine("p1", MoveKind.FREE, null, "«Герой 2, возьмёшь фонарь?»")
        say(line.words)
        val game = saved()
        assertThrows(IllegalArgumentException::class.java) {
            game.copy(remarks = listOf(PublicRemark(0, null, "p3"))).validateRemarks()
        }
        assertThrows(IllegalArgumentException::class.java) { PublicRemark(0, 1, "p2") }
        val group = game.base.story.group
        val same = group.heroes.map { if (it.seat == "p3") it.copy(character = "ГЕРОЙ  2") else it }
        assertNull(CompanionSpeech.addressedHero(group.copy(heroes = same), line))
        val resident = game.residents.copy(neighbours = listOf(Neighbour("Герой 2", "Ремонт лодки")))
        assertNull(CompanionSpeech.record(game.copy(residents = resident), line, gm))
    }

    @Test
    fun anAddressCanFollowTheRequestButMustIdentifyJustOnePlayer() {
        val question = HeroLine("p1", MoveKind.FREE, null, "«Держи крепче, Герой 2 — я рядом!»")
        assertEquals("p2", CompanionSpeech.addressedHero(group, question)?.seat)
        assertNull(CompanionSpeech.addressedHero(group, question.copy(words = "«Герой 1, Герой 2, ждите!»")))
        assertNull(CompanionSpeech.addressedHero(group, question.copy(words = "Герой 2 is waiting for me.")))
        assertEquals("p2", CompanionSpeech.addressedHero(group, question.copy(words = "Герой 2! Подожди."))?.seat)
    }
}
