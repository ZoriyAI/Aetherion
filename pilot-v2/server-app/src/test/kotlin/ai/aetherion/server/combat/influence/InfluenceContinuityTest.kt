package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal abstract class InfluenceFixture : PartyTacticsFixture() {
    protected var readiness = "WILLING"
    protected var skill = "PERSUASION"
    protected var repeat = "NEW"
    protected var assessments = 0
    protected var prior = emptyList<String>()
    protected val request = "Дина, дай нам проверить бумаги."
    protected val end = mapOf("order" to "END_TURN")
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.TACTIC && trialJson.readTree(context).has("influence")) {
            assessments++
            prior = trialJson.readTree(context)["influence"]["previousFailures"].map { it["words"].textValue() }
            trialJson.writeValueAsString(
                mapOf(
                    "attitude" to "INDIFFERENT",
                    "reception" to readiness,
                    "skill" to skill,
                    "repeat" to repeat,
                ),
            )
        } else if (role == StoryRole.TACTIC && trialJson.readTree(context).has("parleyVoice")) {
            trialJson.writeValueAsString(
                mapOf(
                    "onAgreement" to "Я согласна.",
                    "onRefusal" to "Я против.",
                ),
            )
        } else {
            super.gm.propose(role, context)
        }
    }

    protected fun duel() {
        assemble(1)
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 2))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        action = "PARLEY:resident:opening"
    }
}

internal class InfluenceContinuityTest : InfluenceFixture() {
    @Test
    fun legacyDuelAndReadOnlyReplayDoNotConvertRefusalToFailedCheck() {
        duel()
        readiness = "UNWILLING"
        say(request)
        val battle = send(CampaignVerb.CONFIRM)["battle"] as Map<*, *>
        assertEquals(emptyList<Int>(), battle["dice"])
        assertEquals(false, battle["canAct"])
        val game = saved()
        val book = requireNotNull(game.parleys)
        assertFalse(book.attempts.single().agreed)
        val offer = ParleyOffer(game.base.story.history.last().hero, ResidentKey.OPENING, false)
        assertTrue(book.failed(game, offer).isEmpty())
        assertEquals(game, saved())
    }

    @Test
    fun exactRepeatNeedsNoModelAndDifferentArgumentsStillWork() {
        duel()
        readiness = "HESITANT"
        say(request)
        faces.add(1)
        send(CampaignVerb.CONFIRM)
        val game = saved()
        val book = requireNotNull(game.parleys)
        val offer = ParleyOffer(game.base.story.history.last().hero, ResidentKey.OPENING, false)
        assertEquals(1, book.failed(game.copy(minute = game.minute + 1439), offer).size)
        assertTrue(book.failed(game.copy(minute = game.minute + 1440), offer).isEmpty())
        send(CampaignVerb.BATTLE, end)
        npc("END_TURN")
        action = "PARLEY:resident:opening"
        val previousCalls = assessments
        val previousBattle = saved().battle
        for (suffix in listOf(".!", " .", " ! ?", "\u00a0…")) {
            say(request.dropLast(1).uppercase() + suffix)
            val result = send(CampaignVerb.CONFIRM)
            assertEquals(true, (result["battle"] as Map<*, *>)["canAct"])
            assertEquals(1, saved().parleys?.attempts?.size)
            assertEquals(previousCalls, assessments)
            assertEquals(previousBattle, saved().battle)
        }
        readiness = "WILLING"
        say("Дина, сверь печать при двух свидетелях.")
        send(CampaignVerb.CONFIRM)
        assertEquals(previousCalls + 1, assessments)
        assertEquals(listOf(request), prior)
        assertEquals(2, saved().parleys?.attempts?.size)
    }

    @Test
    fun untrustedOrdersCannotSpendOrBypassTheNegotiation() {
        duel()
        val before = saved().battle
        for (key in listOf("INFLUENCE", "RATIFY", "PEACE:resident:opening")) {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to key)) }
        }
        assertFalse(say("Разговариваю только с Лев, не Дина.").containsKey("parley"))
        assertEquals(before, saved().battle)
    }

    @Test
    fun opponentAndEveryConsciousMemberMustAgreeInSequence() {
        assemble(4)
        invite("resident:second")
        for (seat in listOf("p2", "p3", "p4")) {
            reveal(seat)
            if (seat == "p4") faces.addAll(listOf(19, 16, 14, 12, 2))
            join()
        }
        reveal("p1")
        action = "PEACE:resident:opening"
        say("Дина, предлагаю мир.")
        val first = send(CampaignVerb.CONFIRM)
        assertFalse(first.containsKey("parley"))
        assertEquals(false, (first["battle"] as Map<*, *>)["ended"])
        send(CampaignVerb.BATTLE, end)
        reveal("p2")
        action = "PEACE:resident:second"
        say("Лев, давай прекратим бой.")
        send(CampaignVerb.CONFIRM)
        for (seat in listOf("p1", "p3", "p4")) {
            assertEquals("TRUCE_VOTE", (reveal(seat)["parley"] as Map<*, *>)["kind"])
            val consent = cmd(CampaignVerb.CONFIRM)
            assertThrows(IllegalArgumentException::class.java) { run(consent.copy(seat = "p2")) }
            assertEquals(send(CampaignVerb.CONFIRM), run(consent))
            saved()
        }
        assertEquals("TRUCE", (reveal("p2")["battle"] as Map<*, *>)["outcome"])
        assertEquals(2, saved().parleys?.attempts?.size)
    }

    @Test
    fun oldDuelContainsNoInfluenceOrSyntheticAttempts() {
        duel()
        send(CampaignVerb.BATTLE, end)
        val game = saved()
        val payload = trialJson.valueToTree<ObjectNode>(game)
        payload.remove("parleys")
        payload.path("battle").path("decisions").forEach { (it as ObjectNode).remove("influence") }
        assertEquals(game, CampaignDelta.decodeCurrent(payload.toString()))
        assertEquals(game, CampaignDelta.decodeHistory(payload))
    }
}

internal class InfluenceSpeechTest : InfluenceFixture() {
    @Test
    fun protectiveDeEscalationPhraseDoesNotExcludeTargetFromInfluence() {
        duel()
        for (excluded in listOf("не к Дина", "не говорю с Дина", "not to Дина", "except Дина")) {
            assertFalse(say("Предлагаю мир, $excluded.").containsKey("parley"))
        }
        val ruProposal = say("Не трогай Дина, давай перемирие!")
        assertTrue(ruProposal.containsKey("parley"))
        send(CampaignVerb.CANCEL)
        val enProposal = say("Spare Дина, let us stop fighting.")
        assertTrue(enProposal.containsKey("parley"))
        send(CampaignVerb.CANCEL)
    }

    @Test
    fun sameRepeatedUrgeBlockedEvenWhenSkillChanges() {
        duel()
        readiness = "HESITANT"
        skill = "PERSUASION"
        repeat = "NEW"
        say(request)
        faces.add(1)
        send(CampaignVerb.CONFIRM)
        assertEquals(1, saved().parleys?.attempts?.size)
        send(CampaignVerb.BATTLE, end)
        npc("END_TURN")
        action = "PARLEY:resident:opening"
        skill = "INTIMIDATION"
        repeat = "SAME"
        faces.add(20)
        say("Дина, отдай бумаги немедленно!")
        val result = send(CampaignVerb.CONFIRM)
        assertEquals(true, (result["battle"] as Map<*, *>)["canAct"])
        assertEquals(1, saved().parleys?.attempts?.size)
        assertEquals(20, faces.single())
        repeat = "NEW"
        say("Дина, отдай бумаги в обмен на залог.")
        send(CampaignVerb.CONFIRM)
        assertEquals(2, saved().parleys?.attempts?.size)
    }

    @Test
    fun firstFailedApproachIsStillVisibleAfterSixDifferentOnes() {
        duel()
        readiness = "HESITANT"
        val earlier = (1..7).map { "Дина, обменяем бумаги на груз $it." }
        for (words in earlier) {
            action = "PARLEY:resident:opening"
            say(words)
            faces.add(1)
            send(CampaignVerb.CONFIRM)
            send(CampaignVerb.BATTLE, end)
            npc("END_TURN")
        }
        action = "PARLEY:resident:opening"
        repeat = "SAME"
        say("Дина, даю за бумаги первый груз.")
        send(CampaignVerb.CONFIRM)
        assertEquals(earlier, prior)
        assertEquals(7, saved().parleys?.attempts?.size)
    }
}
