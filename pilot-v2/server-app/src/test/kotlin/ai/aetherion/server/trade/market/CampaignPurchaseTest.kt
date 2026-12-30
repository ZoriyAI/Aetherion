package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal open class PurchaseFixture : CampaignPackFixture() {
    protected var proposed = "weapon:dagger"
    protected var vendor = "OPENING"
    protected var calls = 0
    protected var lastContext = ""
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACTIVITY -> {
                calls++
                lastContext = context
                trialJson.writeValueAsString(mapOf("kind" to "BUY_$vendor", "reply" to proposed))
            }
            StoryRole.GM -> {
                lastContext = context
                trialJson.writeValueAsString(SceneOffer(topic, "Кинжал стоит 300 золотых.", ""))
            }
            else -> super.gm.propose(role, context)
        }
    }

    protected fun begin() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
    }

    protected fun cash() = trialJson.valueToTree<ObjectNode>(sheet).put("backgroundGold", true)

    protected fun offer() = say("Куплю у местного торговца оружие.")["activity"] as Map<*, *>

    protected fun confirmation(price: Int = 200) =
        mapOf("seller" to "resident:" + vendor.lowercase(), "weapon" to proposed, "priceCp" to price)

    protected var topic = "ANSWER"

    protected fun ask(words: String): String {
        val line = HeroLine(who, MoveKind.QUESTION, null, words)
        val view = send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to line))
        return (view.getValue("answer") as Narration).reply
    }
}

internal class CampaignPurchaseTest : PurchaseFixture() {
    @Test
    fun classAndBackgroundMoneyAreIndependentAndCannotBeAddedTwice() {
        begin()
        assertEquals(mapOf("classCp" to 15500L, "backgroundCp" to 5000L), run()["startingGold"])
        for (invalid in listOf(
            weaponSheet("weapon:dagger", "DEX").put("classGold", true),
            cash().put("shield", true).put("classGold", true),
            cash().put("backgroundGold", 1),
            cash().put("classGold", false),
        )) {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, invalid) }
        }
        val funded = cash().put("classGold", true)
        assertEquals(20500L, send(CampaignVerb.SHEET, funded)["purseCp"])
        assertNull(run()["startingGold"])
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, funded) }
        assertEquals(20500L, run()["purseCp"])
    }

    @Test
    fun onlyExplicitConfirmedOfferSpendsOnceAndReplayPreservesTwoDistinctWeapons() {
        begin()
        send(CampaignVerb.SHEET, weaponSheet("weapon:dagger", "DEX").put("backgroundGold", true))
        val quote = offer()
        assertEquals(ActivityKind.BUY, quote["kind"])
        assertEquals("Дина", quote["person"])
        assertEquals(200L, quote["priceCp"])
        assertFalse("purse" in lastContext)
        rejectForgedConfirmation()
        send(CampaignVerb.CANCEL)
        assertEquals(5000L, run()["purseCp"])
        assertEquals(1, items().size)
        assertEquals(quote, offer())
        val cmd = cmd(CampaignVerb.CONFIRM, confirmation())
        val done = send(CampaignVerb.CONFIRM, confirmation())
        assertEquals(done, run(cmd))
        assertEquals(2, calls)
        assertEquals(4800L, run()["purseCp"])
        assertEquals(2, items().size)
        val instance = "item:" + cmd.operation
        assertEquals(instance, saved().pack?.stowed?.single()?.instanceId)
        val previous = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { offer() }
        assertEquals(previous, saved())
        send(CampaignVerb.CONTINUE)
        val restored = saved()
        useStore { assertEquals(restored, CampaignChronicle.restore(it.history(base, 0, revision))) }
    }

    private fun rejectForgedConfirmation() {
        val pending = saved()
        for (bad in listOf(
            confirmation(1),
            confirmation() + ("priceCp" to 200.0),
            confirmation() + ("buyer" to "p2"),
            confirmation() + ("seller" to "resident:second"),
            confirmation() + ("weapon" to "weapon:club"),
        )) {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, bad) }
            assertEquals(pending, saved())
        }
    }

    @Test
    fun buyerCanHandOffOneInstanceAndOnlyThatItemChangesOwner() {
        begin()
        send(CampaignVerb.SHEET, cash())
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, sheet)
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        offer()
        send(CampaignVerb.CONFIRM, confirmation())
        val id = saved().pack?.stowed?.single()?.instanceId.orEmpty()
        gear("OFFER", id, "to" to "p2")
        assertFalse("purseCp" in reveal("p2"))
        gear("ACCEPT", id)
        assertEquals(4800L, reveal("p1")["purseCp"])
        assertTrue(items().isEmpty())
        rejects(gearInput("OFFER", id, "to" to "p2"))
        assertEquals("p2", saved().pack?.stowed?.single()?.owner)
        val final = saved()
        useStore { assertEquals(final, CampaignChronicle.restore(it.history(base, 0, revision))) }
    }

    @Test
    fun soldOutAndInsufficientFundsAreSeparateAcrossResidents() {
        begin()
        send(CampaignVerb.SHEET, cash())
        proposed = "weapon:rapier"
        for (resident in listOf("OPENING", "SECOND")) {
            vendor = resident
            assertEquals(2500L, offer()["priceCp"])
            send(CampaignVerb.CONFIRM, confirmation(2500))
        }
        assertEquals(0L, run()["purseCp"])
        vendor = "THIRD"
        offer()
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, confirmation(2500)) }
        assertEquals(before, saved())
        send(CampaignVerb.CANCEL)
        assertEquals(0L, run()["purseCp"])
    }
}

internal class CampaignPriceQuestionTest : PurchaseFixture() {
    @Test
    fun catalogAnswersThePriceDespiteAnInventedAmountInTheModelsProse() {
        begin()
        send(CampaignVerb.SHEET, cash())
        topic = "PRICE:weapon:dagger"
        val answer = ask("Сколько стоит кинжал?")
        assertTrue(answer.contains("Кинжал") && "200 м" in answer && "300" !in answer, answer)
        assertEquals(5000L, run()["purseCp"])
        assertNull(saved().market?.quote)
        assertEquals(0, calls)
        assertTrue(saved().base.story.history.isEmpty())
        topic = "PRICE:magic_item:ring"
        val before = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { ask("Сколько стоит кольцо?") }
        assertEquals(before, saved())
    }

    @Test
    fun ungroundedMoneyIsNotAnAnswer() {
        begin()
        send(CampaignVerb.SHEET, cash())
        assertFalse("300" in ask("Сколько стоит кинжал?"))
    }

    @Test
    fun receiptsArePrivateEvenOutsideRecentHistoryAndAfterTransfer() {
        begin()
        send(CampaignVerb.SHEET, cash())
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, sheet)
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        for (weapon in listOf("dagger", "club", "mace", "spear", "handaxe", "javelin", "sickle")) {
            proposed = "weapon:" + weapon
            val price = offer()["priceCp"] as Long
            send(CampaignVerb.CONFIRM, confirmation(price.toInt()))
        }
        val id = saved().pack?.stowed?.first()?.instanceId.orEmpty()
        gear("OFFER", id, "to" to "p2")
        reveal("p2")
        gear("ACCEPT", id)
        reveal("p1")
        send(CampaignVerb.CONTINUE)
        topic = "RECEIPT:weapon:dagger"
        val answer = ask("У кого и за сколько я купил кинжал?")
        assertTrue("Дина" in answer && "200 м" in answer && "300" !in answer, answer)
        assertFalse("purseCp" in lastContext || "item:" in lastContext)
        assertTrue("RECEIPT:weapon:dagger" in lastContext)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertFalse("Дина" in run().toString())
        assertNull(reveal("p2")["answer"])
        assertThrows(StorageFailure.Unavailable::class.java) { ask("Кто купил кинжал?") }
        assertFalse("RECEIPT:weapon:dagger" in lastContext)
    }
}
