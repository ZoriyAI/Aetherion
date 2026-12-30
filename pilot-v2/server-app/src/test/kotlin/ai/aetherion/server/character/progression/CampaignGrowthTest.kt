package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignGrowthTest : CampaignPartyFixture() {
    private var award = """{"event":1}"""
    private val reviews = mutableListOf<String>()
    private var witnessed = true
    override val gm = StoryPort { role, context ->
        when {
            role.name == "ADVANCEMENT" -> {
                reviews.add(context)
                award
            }
            witnessed && role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            witnessed && role == StoryRole.GM ->
                trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Смотритель услышал.", "Порт снова открыт беженцам."))
            role == StoryRole.ACTIVITY && reply == "SHORT" -> trialJson.writeValueAsString(ActivityOffer("SHORT", ""))
            else -> super.gm.propose(role, context)
        }
    }

    private fun choose(key: String) = send(CampaignVerb.valueOf("GROWTH"), mapOf("decision" to key))
    private fun mode(view: Map<String, Any?>) = (view["growth"] as? Map<*, *>)?.get("mode")

    @Test
    fun aPublicConsequenceOpensReviewAndOneSharedAwardKeepsSeparateRolls() {
        assemble(2, cast = true)
        assertEquals("WAIT", mode(run()))
        assertEquals("REVIEW", mode(say("Подниму флаг перемирия. Никому не говорю слово «Чайка».")))
        assertEquals("CHOOSE", mode(choose("REVIEW")))
        assertFalse(reviews.single().contains("Чайка"))
        val before = saved()
        val command = cmd(CampaignVerb.valueOf("GROWTH"), mapOf("decision" to "ROLL"))
        faces.add(7)
        val rolled = choose("ROLL")
        assertEquals("EARNED", mode(rolled))
        assertEquals(rolled, run(command))
        assertEquals(rolled, run())
        val bard = saved().actor()
        assertEquals(3, bard.slots.single().maximum)
        assertEquals(2, bard.availableHitDice.size)
        assertEquals(bard.maxHp, (rolled["stats"] as Map<*, *>)["hp"])
        assertEquals(before.actors["p2"], saved().actors["p2"])
        assertThrows(IllegalArgumentException::class.java) { choose("FIXED") }
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals("CHOOSE", mode(reveal("p2")))
        assertEquals("EARNED", mode(choose("FIXED")))
        assertEquals(bard, saved().actors["p1"])
        assertEquals(1, reviews.size)
        assertTrue(faces.isEmpty())
        assertThrows(StorageFailure.Conflict::class.java) { run(command) }
    }

    @Test
    fun secondHitDieIsAnOptionalSpendDuringOneHour() {
        assemble(1)
        say("Освободим гавань.")
        choose("REVIEW")
        choose("FIXED")
        witnessed = false
        say("Отдыхаю час.")
        send(CampaignVerb.CONFIRM)
        val start = saved().minute
        faces.addAll(listOf(3, 5))
        val command = cmd(CampaignVerb.REST_SPEND)
        val once = send(CampaignVerb.REST_SPEND)
        assertEquals(once, run(command))
        assertEquals(1, saved().actor().availableHitDice.size)
        assertEquals(3, saved().rest?.face)
        assertThrows(IllegalArgumentException::class.java) { choose("ROLL") }
        send(CampaignVerb.REST_SPEND)
        assertEquals(5, saved().rest?.face)
        assertTrue(saved().actor().availableHitDice.isEmpty())
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REST_SPEND) }
        send(CampaignVerb.REST_FINISH)
        assertEquals(60L, start)
        assertEquals(start, saved().minute)
    }

    @Test
    fun foreignOrMalformedModelVerdictsFailWithoutCommittingOrAppropriatingAnyDecision() {
        assemble(1)
        val before = say("Добиваюсь открытия порта.")
        for (bad in listOf("""{"event":2}""", """{"event":1.0}""", """{"event":true}""", """{"event":1,"xp":300}""", "{")) {
            award = bad
            assertThrows(StorageFailure.Unavailable::class.java) { choose("REVIEW") }
            assertEquals(before, run())
        }
        award = """{"event":0}"""
        assertEquals("WAIT", mode(choose("REVIEW")))
        assertThrows(IllegalArgumentException::class.java) { choose("REVIEW") }
        assertThrows(IllegalArgumentException::class.java) { choose("ROLL") }
        assertEquals("REVIEW", mode(say("Вернём людям их имущество.")))
    }

    @Test
    fun firstDwarfPreviewMatchesEveryAwardIncludingConstitutionAndMinimumBeforeToughness() {
        val expectations = mapOf(
            1 to listOf(2, 2, 2, 2, 2, 2),
            6 to listOf(2, 2, 2, 3, 4, 5),
            14 to listOf(4, 5, 6, 7, 8, 9),
        )
        for ((constitution, expected) in expectations) {
            val hero = growthSheet(ClassBasis.WIZARD, constitution = constitution, species = HeroSpecies.DWARF)
            val preview = firstGrowthRollGains(hero)
            assertEquals(expected, preview)
            for (face in 1..hero.hitDie.value) {
                assertEquals(preview[face - 1], LevelGain.award(hero, true, DicePort { face }).gain)
            }
        }
    }
}
