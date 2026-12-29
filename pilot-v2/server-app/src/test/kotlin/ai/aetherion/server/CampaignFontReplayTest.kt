package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Earns level five through public commands and reopens SQLite for every dispatcher invocation. */
internal class CampaignFontReplayTest : CampaignPartyFixture() {
    private var consequence = "Порт открыт для беженцев."
    private var resting = false
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ADVANCEMENT -> """{"event":1}"""
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer(if (resting) "SHORT" else "NONE", ""))
            StoryRole.GM -> trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Жители подтвердили изменение.", consequence))
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun publicFontPaymentIsIdempotentAfterReopenAndEarlierD6SurvivesActualAdvancement() {
        prepareFifthLevelBard()
        val before = saved()
        assertEquals(5, before.actor().availableHitDice.size)
        assertEquals(6, before.bardicDice.getValue("p2").sides)
        assertEquals(listOf(1, 2, 3), run()["canFontOfInspiration"])
        val command = cmd(CampaignVerb.FONT_OF_INSPIRATION, mapOf("circle" to 3))
        val result = send(CampaignVerb.FONT_OF_INSPIRATION, mapOf("circle" to 3))
        assertEquals(result, run(command))
        assertEquals(result, run())
        val reopened = saved()
        assertEquals(1, reopened.actor().slots.single { it.circle == 3 }.used)
        assertEquals(3, reopened.actor().resources.single { it.pool == Pool.BARDIC_INSPIRATION }.left)
        assertEquals(
            before.actor().resources.filter { it.pool != Pool.BARDIC_INSPIRATION },
            reopened.actor().resources.filter { it.pool != Pool.BARDIC_INSPIRATION },
        )
        assertEquals(before.actors.getValue("p2"), reopened.actors.getValue("p2"))
        assertEquals(before.bardicDice, reopened.bardicDice)
        assertEquals(before.minute, reopened.minute)
        assertFalse("canFontOfInspiration" in result)
        inspire()
        assertEquals(8, saved().bardicDice.getValue("p2").sides)
        assertEquals(1, saved().actor().slots.single { it.circle == 3 }.used)
        completedShortRestReopensWithSpentSlot()
        assertTrue(faces.isEmpty())
    }

    /** Four separate witnessed outcomes earn all receipts without inserting a milestone or level into storage. */
    private fun prepareFifthLevelBard() {
        assemble(cast = true)
        milestone("Порт открыт для беженцев.", "Возвращаю людям доступ в гавань.")
        grow(mapOf("decision" to "FIXED"))
        milestone("Пленные освобождены.", "Добиваюсь освобождения пленных.")
        grow(mapOf("decision" to "FIXED", "subclass" to HeroSubclass.LORE.name))
        milestone("Часы возвращены мастерам.", "Возвращаю украденные часы владельцам.")
        grow(mapOf("decision" to "FIXED", "abilities" to listOf("STR", "DEX")))
        inspire()
        assertEquals(6, saved().bardicDice.getValue("p2").sides)
        milestone("Перевал вновь проходим.", "Снимаю завал на перевале.")
        grow(mapOf("decision" to "FIXED"))
    }

    /** The public rest dispatcher restores Bardic uses while retaining the earlier Font slot expenditure. */
    private fun completedShortRestReopensWithSpentSlot() {
        resting = true
        say("Отдыхаю час после дороги.")
        send(CampaignVerb.CONFIRM)
        assertEquals(3, saved().actor().resources.single { it.pool == Pool.BARDIC_INSPIRATION }.left)
        assertEquals(1, saved().actor().slots.single { it.circle == 3 }.used)
        send(CampaignVerb.REST_FINISH)
        val rested = saved()
        run()
        assertEquals(rested, saved())
    }

    private fun milestone(development: String, words: String) {
        consequence = development
        say(words)
        grow(mapOf("decision" to "REVIEW"))
    }

    private fun grow(input: Map<String, Any>) = send(CampaignVerb.GROWTH, input)

    private fun inspire() = send(CampaignVerb.BARDIC_INSPIRATION, mapOf("target" to "p2", "perceivableAndWithin60Feet" to true))
}
