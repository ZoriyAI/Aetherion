package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignPrivatePurchaseLegacyTest : PurchaseFixture() {
    private var publicSpeech = false
    override val gm = StoryPort { role, context ->
        if (publicSpeech && role == StoryRole.ACTIVITY) {
            trialJson.writeValueAsString(ActivityOffer("NONE", ""))
        } else if (publicSpeech && role == StoryRole.GM) {
            trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Слышу вас.", "На площади стало тише."))
        } else {
            super.gm.propose(role, context)
        }
    }

    private fun purchase(): CampaignSessionV2 {
        begin()
        send(CampaignVerb.SHEET, cash())
        say("Куплю кинжал у Дины. LEGACY_PRIVATE_CANARY")
        send(CampaignVerb.CONFIRM, confirmation())
        return saved()
    }

    @Test
    fun completeJournalRestoresExactPositionWithoutSuppressingOtherPublicWords() {
        val current = purchase()
        val old = PrivatePurchaseLegacy.state(current)
        val decoded = CampaignDelta.decodeCurrent(PrivatePurchaseLegacy.payload(old))
        assertEquals(old, decoded)
        val delta = CampaignDelta.encode(null, old)
        assertFalse(delta.contains("privateHistoryBefore") || delta.contains("\"position\""))
        CampaignDelta.verifyHead(delta, decoded)
        useStore { storage ->
            val recovered = CampaignPurchasePrivacy.restore(storage, base, decoded)
            assertEquals(current.market?.purchases, recovered.market?.purchases)
            assertNull(recovered.market?.privateHistoryBefore)
            val public = Exchange(
                HeroLine("p1", MoveKind.FREE, null, "PUBLIC_AFTER_PURCHASE"),
                Narration(NarrationKind.SCENE, "Слышу.", "Ветер стих."),
            )
            val nextStory = recovered.base.story.copy(history = recovered.base.story.history + public)
            val next = recovered.copy(base = recovered.base.copy(story = nextStory))
            assertEquals(listOf(public), next.withPublicHistory().base.story.history)
            assertEquals(1, CampaignContinuity.context(next, public.hero)["publicHistorySize"])
        }
    }

    @Test
    fun completeLegacyJournalResumesAndKeepsNewPublicEventsAndReceipts() {
        purchase()
        publicSpeech = true
        val decision = HeroLine(who, MoveKind.DECLINE, ThreadName.CENTRAL, "PUBLIC_DECISION_BEFORE_UPGRADE")
        send(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to decision))
        val old = PrivatePurchaseLegacy.state(saved())
        val id = CampaignId("legacy-private-purchase")
        useStore { storage ->
            PrivatePurchaseLegacy.copyJournal(storage, base, id, revision)
        }
        val initial = run(id = id)
        assertFalse(trialJson.writeValueAsString(initial).contains("LEGACY_PRIVATE_CANARY"))
        assertTrue("factLog" in initial)
        assertTrue(trialJson.writeValueAsString(initial).contains("PUBLIC_DECISION_BEFORE_UPGRADE"))
        run(cmd(CampaignVerb.CONTINUE), id)
        revision++
        val line = HeroLine(who, MoveKind.FREE, null, "PUBLIC_AFTER_UPGRADE")
        val visible = run(cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line)), id)
        revision++
        assertTrue(trialJson.writeValueAsString(visible).contains("PUBLIC_AFTER_UPGRADE"))
        assertFalse(trialJson.writeValueAsString(visible).contains("LEGACY_PRIVATE_CANARY"))
        assertEquals(visible, run(id = id))
        useStore { storage ->
            val after = CampaignDelta.decodeCurrent(requireNotNull(storage.load(id)).payload)
            assertNull(after.market?.privateHistoryBefore)
            assertEquals(0, after.market?.purchases?.single()?.position)
            assertEquals(after, CampaignChronicle.restore(storage.history(id, 0L, revision)))
            assertEquals(3, after.base.story.history.size)
            assertEquals(old.base.story.history, after.base.story.history.take(2))
        }
    }

    @Test
    fun snapshotWithoutPurchaseProvenanceReadsPrivatelyAndCannotInventConfirmedHistory() {
        val old = PrivatePurchaseLegacy.state(purchase())
        val id = CampaignId("unproven-private-purchase")
        useStore { storage ->
            val source = requireNotNull(storage.load(base))
            storage.save(source.copy(campaignId = id, payload = PrivatePurchaseLegacy.payload(old)), null)
        }
        val initial = run(id = id)
        assertFalse(trialJson.writeValueAsString(initial).contains("LEGACY_PRIVATE_CANARY"))
        assertTrue("factLog" in initial)
        assertThrows(StorageFailure.Unavailable::class.java) { run(cmd(CampaignVerb.CONTINUE), id) }
        assertEquals(initial, run(id = id))
        useStore { storage ->
            assertEquals(old, CampaignDelta.decodeCurrent(requireNotNull(storage.load(id)).payload))
            assertTrue(storage.history(id, 0L, revision + 1).isEmpty())
        }
    }
}

private object PrivatePurchaseLegacy {
    fun state(game: CampaignSessionV2): CampaignSessionV2 {
        val ledger = game.market ?: return game
        return game.copy(market = ledger.copy(purchases = ledger.purchases.map { it.copy(position = null) }))
    }

    fun payload(game: CampaignSessionV2): String {
        val tree = trialJson.valueToTree<ObjectNode>(game)
        val market = tree.get("market") as? ObjectNode ?: return tree.toString()
        market.remove("privateHistoryBefore")
        market.required("purchases").forEach { (it as ObjectNode).remove("position") }
        return tree.toString()
    }

    fun copyJournal(storage: CampaignStoragePort, from: CampaignId, to: CampaignId, revision: Long) {
        val source = requireNotNull(storage.load(from))
        val events = storage.history(from, 0L, revision)
        var before: CampaignSessionV2? = null
        events.forEachIndexed { index, event ->
            val after = state(CampaignChronicle.restore(events.take(index + 1)))
            val command = CampaignCommand(
                event.operation,
                event.revision - 1,
                event.seat,
                CampaignVerb.valueOf(event.verb),
                trialJson.readTree(event.input),
            )
            val save = source.copy(campaignId = to, stateVersion = event.revision, payload = payload(after))
            storage.transaction { CampaignChronicle.commit(it, save, command, before, after) }
            before = after
        }
    }
}
