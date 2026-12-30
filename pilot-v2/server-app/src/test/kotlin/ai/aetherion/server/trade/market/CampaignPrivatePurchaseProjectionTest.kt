package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

internal class CampaignPrivatePurchaseProjectionTest : PurchaseFixture() {
    @Test
    fun exactQuestionAboutAnotherBuyersPrivateWordsCannotRetrieveTheirPurchase() {
        begin()
        send(CampaignVerb.SHEET, cash())
        say("Куплю у Дины кинжал. Ирисовый шифр.")
        send(CampaignVerb.CONFIRM, confirmation())
        val saved = saved()
        val public = Exchange(HeroLine("p1", MoveKind.FREE, null, "Смотрю на воду."), Narration(NarrationKind.SCENE, "Штиль.", "Светло."))
        val old = public.copy(gm = public.gm.copy(reply = "Янтарный проблеск."))
        val shifted = saved.base.story.copy(history = saved.base.story.history + old + List(9) { public })
        val game = saved.copy(base = saved.base.copy(story = shifted))
        val line = HeroLine("p2", MoveKind.QUESTION, null, "Ирисовый шифр или янтарный проблеск?")
        val context = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(CampaignContinuity.context(game, line))
        assertEquals(10, context["publicHistorySize"].asInt())
        assertEquals(2, context["evidence"].single()["position"].asInt())
        assertFalse(context.toString().contains("Ирисовый"))
        val action = line.copy(kind = MoveKind.FREE, words = "Произношу Ирисовый шифр и показываю Янтарный проблеск.")
        val memory = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(CampaignContinuity.context(game, action))
        assertEquals(listOf(2), memory["evidence"].map { it["position"].asInt() })
        assertFalse("Ирисовый" in memory.toString())
    }

    @Test
    fun purchaseWordsStayPrivateAfterHandoffAndReload() {
        begin()
        send(CampaignVerb.SHEET, cash())
        val privateWords = "Куплю у Дины кинжал. PRIVATE_PURCHASE_CANARY"
        say(privateWords)
        val confirm = cmd(CampaignVerb.CONFIRM, confirmation())
        val purchased = send(CampaignVerb.CONFIRM, confirmation())
        assertEquals(purchased, run(confirm))
        assertEquals(privateWords, saved().base.story.history.single().hero.words)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        val revealed = reveal("p2")
        assertFalse(trialJson.writeValueAsString(revealed).contains("PRIVATE_PURCHASE_CANARY"))
        send(CampaignVerb.CONTINUE)
        assertFalse(trialJson.writeValueAsString(run()).contains("PRIVATE_PURCHASE_CANARY"))
        ask("Что известно об этом месте?")
        assertFalse(lastContext.contains("PRIVATE_PURCHASE_CANARY"))
    }
}
