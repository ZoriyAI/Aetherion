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

internal open class CommissionFixture : ServiceFixture() {
    protected val words = "Нила, перевези саженцы. Получатель — Дина."
    protected val ready = mapOf(
        "scope" to "LOCAL_DUTY",
        "worker" to "W1",
        "recipient" to "OPENING",
        "minutes" to "10",
        "reply" to "",
    )
    protected var decision = ready
    protected val evaluations = mutableListOf<String>()

    override val gm = StoryPort { role, context ->
        if (role == StoryRole.GM && trialJson.readTree(context).path("serviceAssignment").asBoolean()) {
            evaluations += context
            trialJson.writeValueAsString(decision)
        } else {
            super.gm.propose(role, context)
        }
    }

    protected fun hire() {
        send(CampaignVerb.CONFIRM, terms())
        intent = "WORK"
    }

    protected fun propose(text: String = words): Map<String, Any> {
        intent = "WORK"
        val offer = say(text).getValue("activity") as Map<*, *>
        assertEquals("WORK", offer["kind"].toString())
        assertEquals(text, offer["words"])
        assertEquals(provider, offer["person"])
        return listOf("hire", "recipient", "minutes").associateWith { requireNotNull(offer[it]) }
    }

    protected fun waitAnHour() {
        intent = "SHORT"
        say("Отдохну.")
        vote()
        send(CampaignVerb.REST_FINISH)
    }

    protected fun latest() = run()["lastWork"] as Map<*, *>
}

internal class CampaignCommissionTest : CommissionFixture() {
    @Test
    fun delayedReceiptReopensWithoutLeakingTheContractOrRepeatingPayment() {
        fundedSolo()
        hire()
        val proof = propose()
        assertEquals("resident:opening", proof["recipient"])
        assertEquals(proof, (send(CampaignVerb.CONTINUE)["activity"] as Map<*, *>).filterKeys { it in proof.keys })
        assertNull(run()["lastWork"])
        send(CampaignVerb.CANCEL)
        assertNull(run()["lastWork"])
        assertEquals(proof, propose())
        val op = cmd(CampaignVerb.CONFIRM, proof)
        val first = send(CampaignVerb.CONFIRM, proof)
        assertEquals(first, run(op))
        assertEquals(0L, saved().minute)
        assertEquals("RUNNING", latest()["status"].toString())
        assertEquals(10L, latest()["remainingMinutes"])
        topic = "MY_WORK"
        assertTrue("10" in ask("Сколько ещё ждать?"))
        waitAnHour()
        assertEquals("DONE", latest()["status"].toString())
        assertEquals(0L, latest()["remainingMinutes"])
        assertEquals(4800L, run()["purseCp"])
        topic = "ASK_OPENING"
        val answer = ask("Дина, тебе помогли?")
        assertTrue("помнит" in answer)
        assertFalse(provider in answer || "саженцы" in answer || "200" in answer)
        topic = "ASK_SECOND"
        assertTrue("нет личного" in ask("Лев, тебе помогли?"))
        val final = saved()
        assertFalse(messages.last().contains(provider))
        useStore { assertEquals(final, CampaignChronicle.restore(it.history(base, 0, revision))) }
    }
}

internal class CampaignCommissionGuardTest : CommissionFixture() {
    @Test
    fun wrongWorkerWrongRecipientAndModelFailureCannotSpendOrChangeTime() {
        fundedSolo()
        hire()
        val original = saved()
        for (bad in listOf("worker" to "W22", "recipient" to "FOURTH", "minutes" to "5", "reply" to "Работа сделана")) {
            decision = ready + bad
            assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
            assertEquals(original, saved())
        }
        decision = ready + ("recipient" to "SECOND")
        assertNull(say(words)["activity"])
        decision = ready
        assertNull(say("Нила, не помогай. Получатель — Дина.")["activity"])
        val proof = propose()
        val before = saved()
        for (bad in listOf("hire" to "hire:" + "a".repeat(32), "recipient" to "resident:second", "minutes" to 1, "minutes" to 10.0)) {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, proof + bad) }
            assertEquals(before, saved())
        }
        assertNull(run()["lastWork"])
        assertEquals(4800L, run()["purseCp"])
        assertEquals(0L, saved().minute)
    }

    @Test
    fun riskRefusalAndQuestionsLeaveTheWorkerAvailableAndDoNotPromiseCompletion() {
        fundedSolo()
        hire()
        for (scope in listOf("RISK", "OUTSIDE", "REFUSE", "UNCLEAR")) {
            decision = ready.mapValues { "" } + mapOf("scope" to scope, "reply" to "Сначала уточним условия.")
            val response = say(words)
            assertNull(response["activity"])
            assertNull(response["lastWork"])
            assertEquals(0L, saved().minute)
            assertNull(saved().commissions)
        }
        decision = ready
        send(CampaignVerb.CONFIRM, propose())
        val calls = evaluations.size
        assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
        assertEquals(calls, evaluations.size)
        waitAnHour()
        send(CampaignVerb.CONFIRM, propose())
        assertEquals(2, saved().commissions?.orders?.size)
        assertEquals(1, saved().commissions?.results?.size)
        assertEquals(4800L, run()["purseCp"])
    }

    @Test
    fun travelAndAbsenceDoNotMoveTheRecipientOrGiveTheirKnowledgeToNamesakes() {
        fundedSolo()
        hire()
        decision = ready + ("minutes" to "1")
        send(CampaignVerb.CONFIRM, propose())
        intent = "WALK"
        depart()
        vote()
        assertEquals("DONE", latest()["status"].toString())
        assertTrue(saved().receivedHelp().isEmpty())
        assertEquals("Дина", latest()["beneficiary"])
        back()
        vote()
        assertEquals(mapOf(ResidentKey.OPENING to 1L), saved().receivedHelp())
        assertTrue("localServices" in arrivals.last())
        assertFalse(provider in arrivals.last())
    }

    @Test
    fun evenPopulatedOfferFieldsCannotTurnRiskIntoRoutineService() {
        fundedSolo()
        hire()
        for (scope in listOf("RISK", "OUTSIDE", "UNCLEAR", "REFUSE")) {
            decision = ready + ("scope" to scope)
            val response = say("Нила, пробейся сквозь огонь и вступи в бой. Получатель — Дина.")
            assertNull(response["activity"])
            assertNull(saved().commissions)
            assertEquals(0L, saved().minute)
        }
        decision = ready - "scope"
        assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
    }

    @Test
    fun contradictoryLegacyDecisionCannotStartWorkAndValidRetryNeedsConfirmation() {
        fundedSolo()
        hire()
        val before = saved()
        decision = ready + ("kind" to "RULE")
        assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
        assertEquals(before, saved())
        decision = ready
        propose()
        assertNull(run()["lastWork"])
        assertEquals(4800L, run()["purseCp"])
    }

    @Test
    fun injuredRecipientUnavailableAtTheBoundaryDoesNotRememberPartialWork() {
        fundedSolo()
        hire()
        send(CampaignVerb.CONFIRM, propose())
        val before = saved()
        val health = CampaignResident("resident:opening", 0, 4)
        val down = ResidentMemory(health, EncounterResult.NPC_DOWN, setOf("p1"))
        val cast = before.residents.copy(memories = mapOf(ResidentKey.OPENING to down))
        val changed = before.copy(minute = 9, residents = cast).settleWork(revision + 1)
        assertEquals(1L, changed.personalWork()?.remainingMinutes)
        val after = changed.copy(minute = 10).settleWork(revision + 1)
        assertEquals(WorkStatus.INTERRUPTED, after.personalWork()?.status)
        assertTrue(after.receivedHelp().isEmpty())
        assertEquals(after, after.settleWork(revision + 2))
    }
}

internal class SimultaneousCommissionTest : CommissionFixture() {
    @Test
    fun separateWorkersCanFinishAtDifferentTimesInOneRestAndOnlyTheirBeneficiariesKnow() {
        fundedSolo()
        hire()
        draftsQueue += referral + ("person" to "Лиза")
        intent = "HIRE_SECOND"
        val quote = say("Лев, хочу нанять ещё одного перевозчика.")["activity"] as Map<*, *>
        send(CampaignVerb.CONFIRM, mapOf("contact" to quote["contact"], "priceCp" to 200))
        intent = "WORK"
        assertNull(say("Перевези груз. Получатель — Дина.")["activity"])
        assertNull(say("Нила, перевези саженцы одному из жителей.")["activity"])
        send(CampaignVerb.CONFIRM, propose())
        decision = ready + mapOf("recipient" to "SECOND", "minutes" to "30")
        val second = say("Лиза, перевези доски. Получатель — Лев.")["activity"] as Map<*, *>
        send(CampaignVerb.CONFIRM, mapOf("hire" to second["hire"], "recipient" to "resident:second", "minutes" to 30))
        assertTrue(saved().receivedHelp().isEmpty())
        waitAnHour()
        val after = saved()
        assertEquals(4600L, run()["purseCp"])
        assertEquals(mapOf(ResidentKey.OPENING to 10L, ResidentKey.SECOND to 30L), after.receivedHelp())
        assertEquals(1, after.commissions?.results?.values?.map { it.revision }?.distinct()?.size)
        useStore { assertEquals(after, CampaignChronicle.restore(it.history(base, 0, revision))) }
    }
}
