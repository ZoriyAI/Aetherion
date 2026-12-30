package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PlayerNarrationGuardTest : CampaignPartyFixture() {
    private val fixed = Narration(NarrationKind.SCENE, "Житель ждёт ответа.", "Дверь остаётся закрытой.")
    private val line = HeroLine("p1", MoveKind.FREE, null, "Предлагаю обсудить другой путь.")

    @Test
    fun explicitSecondPersonChoicesAreRejectedInBothLanguagesAndFields() {
        for (text in listOf(
            "Вы уже согласились помочь.", "Вы молча уходите.", "You have agreed to pay.", "You have already agreed to pay.",
            "Вы соглашаетесь помочь и уходите.", "Ты уходишь.", "Вы выбираете левую дверь.",
            "Теперь вы берёте ключ.", "You agree to pay.", "You leave the room.", "You take the key.",
            "The keeper waits; you sign the contract.", "Дверь скрипит. Вы отдаёте монету.",
        )) {
            assertTrue(PlayerNarrationGuard.authorsAction(text), text)
            for (offer in listOf(SceneOffer("SCENE", text, "Тихо."), SceneOffer("SCENE", "Тихо.", text))) {
                var calls = 0
                val director = StoryPort { role, _ ->
                    assertEquals(StoryRole.GM, role)
                    calls++
                    trialJson.writeValueAsString(fixed)
                }
                assertEquals(fixed, CampaignFreeVoice.checked(line, "{}", group, encode(offer), director, "{}"))
                assertEquals(1, calls, text)
            }
        }
    }

    @Test
    fun questionsPossibilitiesPerceptionAndNpcQuotesDoNotAuthorActions() {
        for (text in listOf(
            "Вы соглашаетесь помочь?", "Ты уходишь?", "Do you agree?", "You agree to help?",
            "Вы можете уйти.", "Вы видите дверь.", "You can leave.", "You see a door.",
            "Дина говорит: «Вы соглашаетесь и уходите». Дождь продолжается.",
            "The keeper says: “You agree to leave.” The door stays closed.",
            "Дина спрашивает: \"Ты уходишь?\"", "Если вы соглашаетесь, житель достанет карту.",
            "Дина говорит: Вы уходите.",
        )) {
            assertFalse(PlayerNarrationGuard.authorsAction(text), text)
        }
    }

    @Test
    fun repeatedUnauthorizedActionIsRejectedRatherThanReturned() {
        val invented = encode(SceneOffer("SCENE", "Вы соглашаетесь помочь.", "Тихо."))
        var calls = 0
        val director = StoryPort { _, _ ->
            calls++
            invented
        }
        assertThrows(StorageFailure.Unavailable::class.java) {
            CampaignFreeVoice.checked(line, "{}", group, invented, director, "{}")
        }
        assertEquals(1, calls)
    }

    @Test
    fun mixedNonSceneDevelopmentRegeneratesWithoutAccountFocus() {
        for (kind in listOf("RULE", "ASK", "ANSWER")) {
            var calls = 0
            val director = StoryPort { _, _ ->
                calls++
                trialJson.writeValueAsString(fixed)
            }
            val mixed = encode(SceneOffer(kind, "Нужна проверка.", "Житель уже получил плату."))
            assertEquals(fixed, CampaignFreeVoice.checked(line, "{}", group, mixed, director, "{}"))
            assertEquals(1, calls, kind)
        }
    }

    @Test
    fun repeatedMixedDevelopmentStillFailsValidation() {
        val mixed = encode(SceneOffer("RULE", "Нужна проверка.", "Житель уже получил плату."))
        val director = StoryPort { _, _ -> mixed }
        assertThrows(StorageFailure.Unavailable::class.java) {
            CampaignFreeVoice.checked(line, "{}", group, mixed, director, "{}")
        }
    }

    @Test
    fun threadDecisionsAlsoRegenerateSecondPersonActionsAndRetainFinalValidation() {
        for (kind in listOf(MoveKind.DECLINE, MoveKind.FOLLOW)) {
            val decision = HeroLine("p1", kind, ThreadName.CENTRAL, "Мой выбор остаётся моим.")
            val invented = Narration(NarrationKind.SCENE, "Вы соглашаетесь помочь.", "Тихо.")
            assertThrows(IllegalArgumentException::class.java) { CampaignThreadReaction.validate(decision, group, invented) }
            var calls = 0
            val director = StoryPort { _, _ ->
                calls++
                trialJson.writeValueAsString(fixed)
            }
            val accepted = CampaignFreeVoice.checked(decision, "{}", group, trialJson.writeValueAsString(invented), director, "{}")
            CampaignThreadReaction.validate(decision, group, accepted)
            assertEquals(fixed, accepted)
            assertEquals(1, calls)
        }
    }

    private fun encode(offer: SceneOffer) = trialJson.writeValueAsString(offer)
}
