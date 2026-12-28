package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignBardicTest : CampaignPartyFixture() {
    private var checking = false
    private var difficulty = 10

    override val gm = StoryPort { role, context ->
        when {
            checking && role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            checking && role == StoryRole.GM -> trialJson.writeValueAsString(
                SceneOffer("RULE", "Исход проверки ещё неизвестен.", ""),
            )
            checking && role == StoryRole.CHECK -> trialJson.writeValueAsString(
                mapOf(
                    "skill" to "ARCANA",
                    "ability" to "INT",
                    "dc" to difficulty.toString(),
                    "onSuccess" to "Знаки понятны.",
                    "onFailure" to "Знаки остались непонятны.",
                ),
            )
            else -> super.gm.propose(role, context)
        }
    }

    private fun grant(confirmed: Boolean = true) = send(
        CampaignVerb.BARDIC_INSPIRATION,
        mapOf("target" to "p2", "perceivableAndWithin60Feet" to confirmed),
    )

    private fun toRecipient() {
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
    }

    private fun check(dc: Int) {
        checking = true
        difficulty = dc
        say("Изучаю знаки на накладной.")
    }

    @Test
    fun grantAndUseSurviveReplayAndSettleTheOriginalCheck() {
        assemble(cast = true)
        assertEquals(listOf("p2"), (run()["canBardicTargets"] as List<*>).map { (it as Map<*, *>)["id"] })
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) { grant(false) }
        assertEquals(before, saved())
        val command = cmd(CampaignVerb.BARDIC_INSPIRATION, mapOf("target" to "p2", "perceivableAndWithin60Feet" to true))
        val granted = run(command)
        revision++
        assertEquals(granted, run(command))
        val after = saved()
        assertEquals(2, after.actor().resources.single { it.pool == Pool.BARDIC_INSPIRATION }.left)
        assertEquals(6, after.bardicDice.getValue("p2").sides)
        assertEquals(after.minute * 60 + 3600, after.bardicDice.getValue("p2").expiresAt)
        toRecipient()
        check(10)
        faces.add(5)
        val rolled = send(CampaignVerb.ROLL)
        assertEquals(6, (rolled["bardicOffer"] as Map<*, *>)["sides"])
        assertNull(saved().base.lastRoll)
        faces.add(6)
        val decision = cmd(CampaignVerb.BARDIC_DECISION, mapOf("use" to true))
        val result = run(decision)
        revision++
        assertEquals(result, run(decision))
        val final = saved()
        assertFalse("p2" in final.bardicDice)
        assertEquals(listOf(5, 6), final.base.lastRoll?.dice)
        assertEquals(6, final.bardicResult?.face)
        assertEquals(final.base.lastRoll?.success, final.bardicResult?.success)
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BARDIC_DECISION, mapOf("use" to true)) }
        assertEquals(final, saved())
    }

    @Test
    fun declinePreservesDieAndExpiryIsExclusive() {
        assemble(cast = true)
        grant()
        toRecipient()
        check(20)
        faces.add(2)
        send(CampaignVerb.ROLL)
        faces.add(4)
        val die = saved().bardicDice.getValue("p2")
        send(CampaignVerb.BARDIC_DECISION, mapOf("use" to false))
        val final = saved()
        assertEquals(die, final.bardicDice["p2"])
        assertEquals(listOf(2), final.base.lastRoll?.dice)
        assertEquals(listOf(4), faces.toList())
        assertFalse(die.die("p2").availableTo(ai.aetherion.domain.ActorId("p2"), die.expiresAt))
    }

    @Test
    fun longRestRestoresTheSpentCounterAndShortRestDoesNot() {
        assemble(cast = true)
        grant()
        val state = saved()
        val bard = state.sheetForTest()
        val short = CampaignRest.begin(bard, state.actor(), state.minute, RestKind.SHORT).actor
        val long = CampaignRest.begin(bard, short, state.minute + 60, RestKind.LONG).actor
        assertEquals(2, short.resources.single { it.pool == Pool.BARDIC_INSPIRATION }.left)
        assertEquals(3, long.resources.single { it.pool == Pool.BARDIC_INSPIRATION }.left)
    }

    private val armor by lazy {
        val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(path, expectedCatalogHash()).use { HeroArmorTable.load(it) }
    }

    private fun CampaignSessionV2.sheetForTest(): CharacterSheet = sheet(armor)
}
