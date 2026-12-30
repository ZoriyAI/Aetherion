package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import java.nio.file.Files

internal open class LocalWorkIdentityFixture : CommissionFixture() {
    @BeforeEach
    fun retainEvidenceOutsideTheCheckout() {
        directory = Files.createTempDirectory("aetherion-local-work-identity-")
    }

    protected fun recruit(person: String, witness: String, topic: String = "HIRE_OPENING"): String {
        draftsQueue += referral + ("person" to person)
        intent = topic
        val offer = say("$witness, хочу нанять перевозчика.").getValue("activity") as Map<*, *>
        assertEquals(person, offer["person"])
        val confirmation = mapOf("contact" to offer["contact"], "priceCp" to offer["priceCp"])
        val command = cmd(CampaignVerb.CONFIRM, confirmation)
        send(CampaignVerb.CONFIRM, confirmation)
        return "hire:" + command.operation
    }

    protected fun workConfirmation(offer: Map<*, *>) = listOf("hire", "recipient", "minutes").associateWith { requireNotNull(offer[it]) }

    protected fun assertClarification(response: Map<String, Any?>) {
        assertNull(response["activity"])
        assertEquals(NarrationKind.ASK, (response.getValue("answer") as Narration).kind)
    }
}

internal class LocalWorkIdentityTest : LocalWorkIdentityFixture() {
    private fun hireNamesakesAfterPartyJourney(): String {
        begin()
        send(CampaignVerb.SHEET, cash())
        val remote = recruit(provider, "Дина")
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, cash())
        recruit("Ольха", "Дина")
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")

        intent = "WALK"
        depart()
        vote()
        reveal("p2")
        vote()
        reveal("p1")
        val local = recruit(provider, "Ива")
        assertNotEquals(remote, local)
        return local
    }

    @Test
    fun localNamesakeCanReceiveWorkAfterTwoSeatTravelAndChronicleRestore() {
        val local = hireNamesakesAfterPartyJourney()
        val before = saved()
        assertEquals(3, before.services?.contracts?.size)
        assertEquals(setOf(local), before.availableWorkers().keys)
        assertFalse("Ольха" in run().getValue("serviceLog").toString())
        useStore { assertEquals(before, CampaignChronicle.restore(it.history(base, 0, revision))) }

        intent = "WORK"
        val response = say("$provider, перевези саженцы. Получатель — Ива.")
        val activity = response["activity"] as? Map<*, *>
        assertNotNull(activity, "An old namesake at another place must not veto the sole local contract")
        val offer = requireNotNull(activity)
        assertEquals(local, offer["hire"])
        assertEquals(provider, offer["person"])
        assertEquals("Ива", offer["beneficiary"])
        val confirmation = workConfirmation(offer)
        val command = cmd(CampaignVerb.CONFIRM, confirmation)
        val confirmed = send(CampaignVerb.CONFIRM, confirmation)
        assertEquals(confirmed, run(command))
        val after = saved()
        assertEquals(before.minute, after.minute)
        assertEquals(4600L, run()["purseCp"])
        assertEquals(local, after.commissions?.orders?.single()?.task?.hire)
        assertEquals(WorkStatus.RUNNING, after.personalWork()?.status)
        useStore { assertEquals(after, CampaignChronicle.restore(it.history(base, 0, revision))) }
        val assessment = trialJson.readTree(evaluations.single())
        assertEquals(1, assessment.path("workers").size())
        assertFalse("Ольха" in assessment.toString() || "priceCp" in assessment.toString())
    }
}

internal class LocalWorkIdentityGuardTest : LocalWorkIdentityFixture() {
    @Test
    fun explicitlyNamedRemoteWorkerCannotBeReplacedWithTheSoleLocalWorker() {
        fundedSolo()
        recruit(provider, "Дина")
        intent = "WALK"
        depart()
        vote()
        recruit("Вереск", "Ива")
        val before = saved()
        intent = "WORK"
        val response = say("$provider, перевези саженцы. Получатель — Ива.")
        assertClarification(response)
        assertTrue((response["answer"] as Narration).reply.contains("другом месте"))
        assertEquals(before.minute, saved().minute)
        assertNull(saved().commissions)
        assertEquals(4600L, run()["purseCp"])
        val mixed = say("$provider и Вереск, перевезите саженцы. Получатель — Ива.")
        assertClarification(mixed)
        assertNull(saved().commissions)
    }

    @Test
    fun explicitlyNamedBusyWorkerCannotBeReplacedWithTheSoleFreeWorker() {
        fundedSolo()
        recruit(provider, "Дина")
        recruit("Вереск", "Лев", "HIRE_SECOND")
        intent = "WORK"
        val initial = say(words).getValue("activity") as Map<*, *>
        send(CampaignVerb.CONFIRM, workConfirmation(initial))
        val before = saved()
        val response = say(words)
        assertClarification(response)
        assertTrue((response["answer"] as Narration).reply.contains("занят"))
        assertEquals(before.commissions, saved().commissions)
        assertEquals(before.minute, saved().minute)
        assertEquals(1, saved().commissions?.orders?.size)
    }

    @Test
    fun unnamedWorkerRemainsAmbiguousWhenTwoLocalContractsAreAvailable() {
        fundedSolo()
        recruit(provider, "Дина")
        recruit("Вереск", "Лев", "HIRE_SECOND")
        val before = saved()
        intent = "WORK"
        val response = say("Перевези саженцы. Получатель — Дина.")
        assertClarification(response)
        assertEquals(before.minute, saved().minute)
        assertNull(saved().commissions)
        assertTrue(saved().availableWorkers().size == 2)
    }

    @Test
    fun explicitlyNamedExpiredWorkerCannotBeReplacedWithTheSoleActiveWorker() {
        fundedSolo()
        recruit(provider, "Дина")
        repeat(24) { waitAnHour() }
        recruit("Вереск", "Лев", "HIRE_SECOND")
        val before = saved()
        assertEquals(1440L, before.minute)
        assertEquals(1, before.availableWorkers().size)
        intent = "WORK"
        val response = say(words)
        assertClarification(response)
        assertTrue((response["answer"] as Narration).reply.contains("истёк"))
        assertEquals(before.minute, saved().minute)
        assertNull(saved().commissions)
        assertEquals(4600L, run()["purseCp"])
    }
}
