package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

internal class CampaignPrivatePurchaseProjectionTest : PurchaseFixture() {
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
