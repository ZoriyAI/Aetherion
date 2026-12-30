package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A duration available to one provider must not authorize the same duration for a different hire. */
internal class CommissionPlanningTest : LocalWorkIdentityFixture() {
    private fun differentWindows(): CampaignSessionV2 {
        fundedSolo()
        recruit(provider, "Дина")
        recruit("Вереск", "Лев", "HIRE_SECOND")
        val game = saved()
        val book = requireNotNull(game.services)
        val contracts = book.contracts.mapIndexed { index, hire -> hire.copy(minute = index * 60L) }
        return game.copy(minute = 1435, services = book.copy(contracts = contracts))
    }

    @Test
    fun invalidPairIsAQuestionWithoutReplacingTheNamedWorkerOrPlacingAnOrder() {
        val game = differentWindows()
        val line = HeroLine(game.base.active, MoveKind.FREE, null, words)
        val response = CommissionDirector(game).propose(line, gm)
        assertEquals(NarrationKind.ASK, response.base.answer?.kind)
        assertTrue(requireNotNull(response.base.answer).reply.contains("5"))
        assertNull(response.activity)
        assertEquals(game.minute, response.minute)
        assertEquals(game.services, response.services)
        assertEquals(game.commissions, response.commissions)
        assertEquals(game.base.revision, response.base.revision)
    }

    @Test
    fun contextListsOnlyFeasibleWindowsForEachAliasAndConfirmationRechecksTime() {
        val game = differentWindows()
        val line = HeroLine(game.base.active, MoveKind.FREE, null, words)
        val checked = StoryPort { role, context ->
            assertEquals(StoryRole.GM, role)
            val tree = trialJson.readTree(context)
            assertEquals(listOf(1), tree.path("workWindows").path("W1").map { it.intValue() })
            assertEquals(listOf(1, 10, 30, 60), tree.path("workWindows").path("W2").map { it.intValue() })
            assertFalse(context.contains("hire:"))
            trialJson.writeValueAsString(ready + ("minutes" to "1"))
        }
        val offer = requireNotNull(CommissionDirector(game).propose(line, checked).commissions?.pending)
        assertEquals(game.availableWorkers().keys.first(), offer.hire)
        offer.check(game.copy(minute = 1439))
        assertThrows(IllegalArgumentException::class.java) { offer.check(game.copy(minute = 1440)) }
    }

    @Test
    fun equalRevisionAndHireAliasesDoNotShareAPlanWithAnotherSeatOrWorld() {
        val first = privateHire("Нила")
        val second = CommissionPlanningTest().apply { retainEvidenceOutsideTheCheckout() }.privateHire("Вереск")
        assertEquals(first.revision, second.revision)
        assertEquals(first.minute, second.minute)
        assertEquals("Нила", first.available().values.single().entry.terms.person)
        assertEquals("Вереск", second.available().values.single().entry.terms.person)
    }

    private fun privateHire(person: String): CommissionPlanner {
        begin()
        send(CampaignVerb.SHEET, cash())
        val hire = recruit(person, "Дина")
        val owner = LocalCommissionPlanner(saved())
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        val guest = LocalCommissionPlanner(saved())
        assertNull(guest.window(hire))
        assertTrue(guest.available().isEmpty())
        return owner
    }
}
