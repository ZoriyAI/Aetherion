package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Embedded direct speech keeps its listener without turning quoted wishes into another player's move. */
internal class CompanionEmbeddedSpeechTest : CompanionContextFixture() {
    @Test
    fun oneEmbeddedAddressUsesTheWholeMoveForIntentAndRetainsTheExactSeat() {
        assemble(3)
        scope = "WORDS"
        val before = saved()
        val words = "Не беру чужие вещи. Говорю тихо спутнику: «Герой 2, пойдём дальше?» Сам остаюсь на месте."
        calls.clear()
        val command = cmd(CampaignVerb.SPEAK, mapOf("line" to HeroLine(who, MoveKind.FREE, null, words), "confirmed" to true))
        val result = run(command)
        revision++
        assertEquals(result, run(command))
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW), calls)
        val game = saved()
        assertEquals("p2", game.remarks?.single()?.addressedTo)
        assertEquals(words, game.base.story.history.single().hero.words)
        assertEquals(before.actors, game.actors)
        assertEquals(before.growth, game.growth)
        assertNull(game.base.pending)
        assertEquals("p1", game.base.active)
        passTo("p2")
        assertEquals("p1", run()["addressedBy"])
    }

    @Test
    fun embeddedAddressWithIndependentPlayKeepsItsWorldOutcomeAndActionMarker() {
        assemble(3)
        scope = "PLAY"
        val words = "Говорю спутнику: «Герой 2, стой!» Я осматриваю щель."
        say(words)
        val game = saved()
        assertEquals("p2", game.remarks?.single()?.addressedTo)
        assertEquals(true, game.remarks?.single()?.withAction)
        assertEquals("p2", sent.getValue(StoryRole.GM).path("companionRecipient").textValue())
        assertEquals("Вода убывает.", game.base.story.history.single().gm.reply)
        assertFalse("statementsOnly" in CampaignContinuity.project(game, HeroLine(who, MoveKind.FREE, null, words)).fields)
    }

    @Test
    fun failedEmbeddedResponseAsksOnceThenEndsWithoutCommittingEitherMove() {
        assemble(3)
        val before = saved()
        invalidReplies = 4
        val words = "Не беру чужие вещи. Говорю тихо спутнику: «Герой 2, пойдём дальше?» Сам остаюсь на месте."
        say(words)
        assertEquals(NarrationKind.ASK, saved().base.answer?.kind)
        assertTrue(saved().base.pending != null)
        assertEquals(before.base.story.history, saved().base.story.history)
        assertNull(saved().remarks)
        say("Говорю спутнику: «Герой 2, пойдём дальше?» Сам остаюсь здесь.")
        val after = saved()
        assertEquals(0, invalidReplies)
        assertEquals(NarrationKind.ANSWER, after.base.answer?.kind)
        assertNull(after.base.pending)
        assertNull(after.base.plan)
        assertNull(after.remarks)
        assertEquals(before.base.story.history, after.base.story.history)
        assertEquals(before.actors, after.actors)
        assertEquals(before.growth, after.growth)
        send(CampaignVerb.CONTINUE)
        passTo("p2")
    }
}

/** Structural address guards are independent of the model's whole-move scope decision. */
internal class CompanionEmbeddedGuardTest : CompanionContextFixture() {
    @Test
    fun explicitEmbeddedAddressesWorkForAlternateNamesSeatsAndQuoteStyles() {
        val heroes = draft(3).heroes.map {
            val name = when (it.seat) {
                "p1" -> "Alina"
                "p2" -> "Boris"
                else -> "Vera"
            }
            it.copy(character = name)
        }
        val company = group.copy(heroes = heroes)
        for (words in listOf(
            "I say quietly to my companion: “Alina, shall we go on?” I stay here.",
            "I ask my companion: \"Alina, will you wait?\" I inspect the hinge.",
        )) {
            val line = HeroLine("p2", MoveKind.FREE, null, words)
            assertEquals("p1", CompanionSpeech.addressedHero(company, line)?.seat, words)
            assertEquals("p1", CompanionSpeech.actionRecipient(company, line, clarification = false)?.seat, words)
        }
    }

    @Test
    fun exhaustionKeepsTheOriginalAddressWhenTheClarificationDoesNotRepeatTheName() {
        assemble(3)
        val before = saved()
        invalidReplies = 4
        say("Говорю спутнику: «Герой 2, пойдём дальше?» Сам остаюсь здесь.")
        assertEquals(NarrationKind.ASK, saved().base.answer?.kind)
        say("Я только говорю, сам остаюсь на месте.")
        val after = saved()
        assertEquals(NarrationKind.ANSWER, after.base.answer?.kind)
        assertNull(after.base.pending)
        assertNull(after.remarks)
        assertEquals(before.base.story.history, after.base.story.history)
        assertEquals(before.actors, after.actors)
    }

    @Test
    fun mentionsReportedSpeechAmbiguityAndBareQuotePlusActionDoNotAcquireAListener() {
        val company = group.copy(heroes = draft(3).heroes)
        for (words in listOf(
            "Вспоминаю Героя 2. Осматриваю дверь.",
            "Читаю письмо: «Герой 2, стой!»",
            "Пересказываю слова стража: «Герой 2, стой!»",
            "I read the letter aloud: “Герой 2, wait!”",
            "I repeat what the guard said: “Герой 2, wait!”",
            "Говорю спутникам: «Герой 2, Герой 3, ждите!»",
            "Говорю спутнику: «Герой 2, стой!» «Подожди!»",
            "Говорю спутнику: «Герой 2, стой!”",
            "Говорю спутнику: «Дина, стой!»",
            "«Герой 2, стой!» Поднимаю доску.",
        )) {
            val line = HeroLine("p1", MoveKind.FREE, null, words)
            assertNull(CompanionSpeech.addressedHero(company, line), words)
            assertNull(CompanionSpeech.actionRecipient(company, line, clarification = false), words)
        }
    }

    @Test
    fun anEmbeddedAddressCannotBypassAResidentIdentityCollision() {
        assemble(3)
        val game = saved()
        val residents = game.residents.copy(neighbours = listOf(Neighbour("Герой 2", "Нужен кров")))
        val line = HeroLine(who, MoveKind.FREE, null, "Говорю спутнику: «Герой 2, подожди!»")
        assertEquals("p2", CompanionSpeech.addressedHero(game.base.story.group, line)?.seat)
        assertNull(CompanionSpeech.record(game.copy(residents = residents), line, gm))
        assertNull(CompanionSpeech.actionSeat(game.copy(residents = residents), line, clarification = false))
    }

    @Test
    fun aSecondListenerOutsideTheQuotationDoesNotBecomeAPersonalMessage() {
        assemble(3)
        scope = "WORDS"
        val game = saved()
        for (listener in listOf("Герой 3", "Дина")) {
            val words = "Говорю спутнику: «Герой 2, стой!» $listener, подожди!"
            val line = HeroLine(who, MoveKind.FREE, null, words)
            assertNull(CompanionSpeech.record(game, line, gm), words)
            assertNull(CompanionSpeech.actionSeat(game, line, clarification = false), words)
        }
    }

    @Test
    fun anUnrelatedOrAnotherSeatsOriginalCannotAuthorizeNamelessExhaustion() {
        val followup = HeroLine("p1", MoveKind.FREE, null, "Остаюсь на месте.")
        val original = followup.copy(words = "Говорю спутнику: «Герой 2, подождёшь?»")
        val valid = trialJson.readTree(trialJson.writeValueAsString(mapOf("clarification" to mapOf("original" to original))))
        assertEquals(NarrationKind.ANSWER, CompanionSpeech.clarify(group, followup, valid)?.kind)
        for (unrelated in listOf(
            original.copy(seat = "p2"),
            original.copy(kind = MoveKind.QUESTION),
            original.copy(words = "Думаю о Герое 2."),
            original.copy(words = "Читаю письмо: «Герой 2, подождёшь?»"),
        )) {
            val data = trialJson.readTree(trialJson.writeValueAsString(mapOf("clarification" to mapOf("original" to unrelated))))
            assertNull(CompanionSpeech.clarify(group, followup, data))
        }
    }
}
