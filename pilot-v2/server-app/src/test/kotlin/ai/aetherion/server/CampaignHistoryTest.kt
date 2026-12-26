package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignHistoryTest : CampaignRuntimeFixture() {
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ARCHITECT) {
            val premise = trialJson.readTree(context).required("premise").textValue()
            trialJson.writeValueAsString(Setting(premise, "Дина", "Ночлег", "Полдень", "Ключ", "Туман"))
        } else {
            super.gm.propose(role, context)
        }
    }

    private fun history(): List<CampaignEvent> {
        var events = emptyList<CampaignEvent>()
        useStore { events = it.history(base, 0L, revision) }
        return events
    }

    private fun saved(): CampaignSessionV2 {
        var state: CampaignSessionV2? = null
        useStore { state = trialJson.readValue(requireNotNull(it.load(base)).payload, CampaignSessionV2::class.java) }
        return requireNotNull(state)
    }

    @Test
    fun overwrittenAndUndoneDraftsRemainReplayableAfterAcceptance() {
        val states = mutableListOf<CampaignSessionV2>()
        send(CampaignVerb.CREATE, group)
        states += saved()
        listOf("Сады на крышах", "Подводные архивы").forEach {
            send(CampaignVerb.EDIT, mapOf("premise" to it))
            states += saved()
        }
        send(CampaignVerb.UNDO)
        states += saved()
        send(CampaignVerb.EDIT, mapOf("premise" to "Горные стеклодувы"))
        states += saved()
        send(CampaignVerb.ACCEPT)
        states += saved()
        val events = history()
        assertEquals(listOf("CREATE", "EDIT", "EDIT", "UNDO", "EDIT", "ACCEPT"), events.map { it.verb })
        assertEquals((1L..revision).toList(), events.map { it.revision })
        assertEquals(states, events.indices.map { CampaignChronicle.restore(events.take(it + 1)) })
        val places = listOf(group.premise, "Сады на крышах", "Подводные архивы", "Сады на крышах", "Горные стеклодувы", "Горные стеклодувы")
        assertEquals(places, states.map { it.base.story.world.place })
        assertTrue(saved().base.previous.isEmpty())
    }

    @Test
    fun questionsAndUnresolvedClaimsAreRecordedWithoutBecomingFacts() {
        launch()
        reply = "ANSWER"
        val question = HeroLine(who, MoveKind.QUESTION, null, "Я уже получил ключ?")
        send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to question))
        assertTrue(saved().base.story.history.isEmpty())
        assertEquals("QUESTION", trialJson.readTree(history().last().input)["line"]["kind"].textValue())
        reply = "ASK"
        val claim = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to question.copy(kind = MoveKind.FREE)))
        val asked = run(claim)
        revision++
        val events = history()
        assertEquals(asked, run(claim))
        assertThrows(StorageFailure.Conflict::class.java) { run(claim.copy(seat = "p2")) }
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.ROLL)) }
        assertEquals(events, history())
        assertTrue(saved().base.story.history.isEmpty())
        assertEquals(question.words, saved().base.pending?.words)
        send(CampaignVerb.CANCEL)
        assertNull(saved().base.pending)
        assertEquals(saved(), CampaignChronicle.restore(history()))
    }

    @Test
    fun identicalWeaponsKeepSeparateIdentitiesAndHandoffHidesHistory() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        val input = trialJson.valueToTree<ObjectNode>(sheet).put("weapon", "weapon:dagger").put("weaponAbility", "DEX")
        send(CampaignVerb.SHEET, input)
        val first = saved().equipped.getValue("p1")
        val hidden = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("revision", "phase", "seat"), hidden.keys)
        assertEquals(hidden, run())
        assertEquals(saved(), CampaignChronicle.restore(history()))
        who = "p2"
        send(CampaignVerb.REVEAL)
        send(CampaignVerb.SHEET, input)
        val second = saved().equipped.getValue("p2")
        assertNotEquals(first.instanceId, second.instanceId)
        val versions = history().flatMap { it.objects }.filter { it.key in setOf(first.instanceId, second.instanceId) }
        assertEquals(setOf(first.instanceId, second.instanceId), versions.map { it.key }.toSet())
        assertTrue(versions.all { it.basis == "weapon:dagger" && it.state != null })
        assertEquals(saved(), CampaignChronicle.restore(history()))
    }

    @Test
    fun interruptedReactionReplaysAndDeclineRetriesNeverSpendDice() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val paused = send(CampaignVerb.NPC_STEP)
        val interrupted = saved()
        assertEquals(true, (paused["battle"] as Map<*, *>)["reaction"])
        assertEquals(paused, run())
        assertEquals(interrupted, CampaignChronicle.restore(history()))
        faces.add(17)
        val decline = cmd(CampaignVerb.REACT, mapOf("accept" to false))
        val after = send(CampaignVerb.REACT, mapOf("accept" to false))
        val declined = history()
        assertEquals(after, run(decline))
        assertThrows(StorageFailure.Conflict::class.java) {
            run(decline.copy(input = trialJson.valueToTree(mapOf("accept" to true))))
        }
        assertEquals(declined, history())
        assertEquals(10, (after["battle"] as Map<*, *>)["distance"])
        action = "TRUCE"
        send(CampaignVerb.NPC_STEP)
        assertThrows(StorageFailure.Conflict::class.java) { run(decline) }
        assertEquals(listOf(17), faces.toList())
        assertEquals(saved(), CampaignChronicle.restore(history()))
        assertEquals(interrupted, CampaignChronicle.restore(history().take(interrupted.base.revision.toInt())))
    }
}
