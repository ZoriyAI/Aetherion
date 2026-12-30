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

internal class CampaignThirdGrowthTest : CampaignPartyFixture() {
    private var verdict = """{"event":1}"""
    private var consequence = "Порт снова открыт беженцам."
    private val reviews = mutableListOf<String>()
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ADVANCEMENT -> verdict.also { reviews.add(context) }
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            StoryRole.GM -> trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Смотритель услышал.", consequence))
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun secondIndependentMilestoneKeepsMixedLevelsAndReopensTheExactRolledReceipt() {
        firstMilestone()
        val first = saved()
        secondMilestone()
        grow("REVIEW")
        val ready = saved()
        assertTrue(requireNotNull(ready.growth?.thirdWindow?.evidence) > requireNotNull(first.growth?.evidence))
        assertFalse(reviews.last().contains("Порт снова открыт беженцам."))
        assertTrue(reviews.last().contains(consequence))
        faces.add(7)
        val command = cmd(CampaignVerb.GROWTH, mapOf("decision" to "ROLL", "subclass" to "CHAMPION"))
        val rolled = grow("ROLL", "CHAMPION")
        assertEquals(rolled, run(command))
        assertEquals(rolled, run())
        val after = saved()
        assertEquals(7, after.growth?.gains?.get("p1")?.third?.face)
        assertEquals(HeroSubclass.CHAMPION, after.growth?.gains?.get("p1")?.third?.subclass)
        assertEquals(3, after.actors.getValue("p1").availableHitDice.size)
        assertEquals(first.actors["p2"], after.actors["p2"])
        assertNull(after.growth?.gains?.get("p2"))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals("CHOOSE", (reveal("p2")["growth"] as Map<*, *>)["mode"])
        grow("FIXED")
        assertEquals(2, saved().actors.getValue("p2").availableHitDice.size)
        assertEquals(after.actors["p1"], saved().actors["p1"])
        assertEquals(2, reviews.size)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun firstMilestoneCannotBeReusedAndAnExplicitMatchingSubclassPrecedesAnyRoll() {
        firstMilestone()
        faces.add(9)
        val first = saved()
        assertEquals("WAIT", thirdMode(run()))
        assertThrows(IllegalArgumentException::class.java) { grow("REVIEW") }
        assertThrows(IllegalArgumentException::class.java) { grow("ROLL", "CHAMPION") }
        assertEquals(first, saved())
        secondMilestone()
        grow("REVIEW")
        val before = saved()
        val beforeView = run()
        for (path in listOf(null, "", "BERSERKER", "UNKNOWN")) {
            assertThrows(IllegalArgumentException::class.java) { grow("ROLL", path) }
            assertEquals(listOf(9), faces.toList())
            assertEquals(before, saved())
            assertEquals(beforeView, run())
        }
        grow("ROLL", "CHAMPION")
        assertEquals(9, saved().growth?.gains?.get("p1")?.third?.face)
        assertTrue(faces.isEmpty())
        assertThrows(IllegalArgumentException::class.java) { grow("FIXED", "CHAMPION") }
    }

    @Test
    fun zeroAndMalformedSecondReviewsCommitNoThirdLevelAward() {
        firstMilestone()
        secondMilestone()
        val before = saved()
        val view = run()
        for (bad in listOf("""{"event":2}""", """{"event":1.0}""", """{"event":true}""", """{"event":1,"xp":900}""", "{")) {
            verdict = bad
            assertThrows(StorageFailure.Unavailable::class.java) { grow("REVIEW") }
            assertEquals(before, saved())
            assertEquals(view, run())
        }
        verdict = """{"event":0}"""
        assertEquals("WAIT", thirdMode(grow("REVIEW")))
        assertEquals(before.actors, saved().actors)
        assertEquals(before.growth?.gains, saved().growth?.gains)
        assertNull(saved().growth?.thirdWindow)
        assertThrows(IllegalArgumentException::class.java) { grow("ROLL", "CHAMPION") }
        assertThrows(IllegalArgumentException::class.java) { grow("REVIEW") }
        assertTrue(faces.isEmpty())
    }

    private fun firstMilestone() {
        assemble(2)
        say("Добиваюсь открытия порта для беженцев.")
        grow("REVIEW")
        grow("FIXED")
    }

    private fun secondMilestone() {
        consequence = "Пленные освобождены и вернулись домой."
        assertEquals("REVIEW", thirdMode(say("Договариваюсь об освобождении пленных.")))
    }

    private fun grow(decision: String, subclass: String? = null): Map<String, Any?> = send(
        CampaignVerb.GROWTH,
        mapOf("decision" to decision) + subclass?.let { mapOf("subclass" to it) }.orEmpty(),
    )

    private fun thirdMode(view: Map<String, Any?>) = ((view["growth"] as Map<*, *>)["third"] as Map<*, *>)["mode"]
}
