package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

/** Tests the real campaign adapter and its slot balance, rather than the standalone rules helper alone. */
internal class CampaignFontOfInspirationTest : CampaignPartyFixture() {
    private val ruleCatalog by lazy {
        SqliteCatalogAdapter(Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite"), expectedCatalogHash())
    }
    private val engine by lazy { CampaignBattle(ruleCatalog, ai.aetherion.rules.DicePort { error("Font never rolls") }) }

    @AfterEach
    fun closeRuleCatalog() = ruleCatalog.close()

    @Test
    fun explicitSlotRestoresExactlyOneUseWithoutSpendingAnyActionOrChangingAnotherHero() {
        val game = ready()
        assertEquals(listOf(1, 2, 3), game.fontCircles(engine))
        val before = game.actor()
        val command = cmd(CampaignVerb.FONT_OF_INSPIRATION, mapOf("circle" to 3))
        val next = game.recoverFont(command, engine)
        assertEquals(before.slots.map { if (it.circle == 3) it.copy(used = 1) else it }, next.actor().slots)
        assertEquals(
            before.resources.map {
                if (it.pool ==
                    Pool.BARDIC_INSPIRATION
                ) {
                    it.copy(left = it.left + 1)
                } else {
                    it
                }
            },
            next.actor().resources,
        )
        assertEquals(game.actors.getValue("p2"), next.actors.getValue("p2"))
        assertEquals(game.minute, next.minute)
        assertEquals(emptyList<Int>(), next.fontCircles(engine))
        assertThrows(IllegalArgumentException::class.java) { next.recoverFont(command, engine) }
        assertEquals(3, before.resources.single { it.pool == Pool.BARDIC_INSPIRATION }.maximum)
        assertFalse(game.actor().slots.any { it.used > 0 })
    }

    @Test
    fun unavailableSlotWrongCircleMalformedInputOtherSeatAndPendingDecisionRejectBeforeMutation() {
        val game = ready()
        val empty = game.copy(
            actors =
            game.actors + ("p1" to game.actor().copy(slots = game.actor().slots.map { it.copy(used = it.maximum) })),
        )
        assertEquals(emptyList<Int>(), empty.fontCircles(engine))
        assertThrows(IllegalArgumentException::class.java) {
            empty.recoverFont(cmd(CampaignVerb.FONT_OF_INSPIRATION, mapOf("circle" to 1)), engine)
        }
        for (input in listOf(
            mapOf("circle" to 0),
            mapOf("circle" to 4),
            mapOf("circle" to 1.5),
            mapOf("circle" to "1"),
            emptyMap(),
            mapOf("circle" to 1, "extra" to true),
        )) {
            assertThrows(IllegalArgumentException::class.java) { game.recoverFont(cmd(CampaignVerb.FONT_OF_INSPIRATION, input), engine) }
        }
        val wrong = cmd(CampaignVerb.FONT_OF_INSPIRATION, mapOf("circle" to 1)).copy(seat = "p2")
        assertThrows(IllegalArgumentException::class.java) { game.recoverFont(wrong, engine) }
        val pending = game.copy(rest = RestWindow(null, 0))
        assertEquals(emptyList<Int>(), pending.fontCircles(engine))
        assertThrows(IllegalArgumentException::class.java) {
            pending.recoverFont(cmd(CampaignVerb.FONT_OF_INSPIRATION, mapOf("circle" to 1)), engine)
        }
        val fourth = game.copy(growth = CampaignGrowth(gains = mapOf("p1" to fourthFeatureGain(ClassBasis.BARD))))
        val fourthSheet = fourth.sheet(engine.armorTable)
        val fourthActor = ActorRuntimeState.fresh(fourthSheet).withClassCounters(fourthSheet)
        val belowFive = fourth.copy(actors = fourth.actors + ("p1" to fourthActor))
        assertEquals(emptyList<Int>(), belowFive.fontCircles(engine))
    }

    @Test
    fun campaignShortRestRefreshesFontAtFiveAndTheGrantedD6SurvivesSourceGrowth() {
        val game = ready()
        val sheet = game.sheet(engine.armorTable)
        val rested = CampaignRest.begin(sheet, game.actor(), game.minute, RestKind.SHORT).actor
        assertEquals(3, rested.resources.single { it.pool == Pool.BARDIC_INSPIRATION }.left)
        val old = game.copy(bardicDice = mapOf("p2" to StoredBardicDie("p1", 6, game.minute * 60 + 3600)))
        old.validateBardic(engine)
        assertEquals(6, old.bardicDice.getValue("p2").sides)
        val tooLarge = old.copy(bardicDice = mapOf("p2" to StoredBardicDie("p1", 10, game.minute * 60 + 3600)))
        assertThrows(IllegalArgumentException::class.java) { tooLarge.validateBardic(engine) }
        val wrongSource = old.copy(bardicDice = mapOf("p1" to StoredBardicDie("p2", 6, game.minute * 60 + 3600)))
        assertThrows(IllegalArgumentException::class.java) { wrongSource.validateBardic(engine) }
    }

    @Test
    fun stableUnconsciousBardGetsNeitherAnOfferNorASlotCharge() {
        val before = ready()
        val fallen = before.actor().copy(
            currentHp = 0,
            conditions = setOf(Condition.UNCONSCIOUS, Condition.PRONE),
            unconsciousFromHp = true,
            death = RuntimeDeath(0, 0, true, false),
        )
        val game = before.copy(actors = before.actors + ("p1" to fallen))
        assertEquals(emptyMap<String, Any>(), game.fontView(engine, true))
        val command = cmd(CampaignVerb.FONT_OF_INSPIRATION, mapOf("circle" to 1))
        assertThrows(IllegalArgumentException::class.java) { game.recoverFont(command, engine) }
        assertEquals(fallen, game.actor())
    }

    private fun ready(): CampaignSessionV2 {
        assemble(cast = true)
        val initial = saved()
        val gain = fifthFeatureGain(ClassBasis.BARD)
        val advanced = initial.copy(growth = CampaignGrowth(gains = mapOf("p1" to gain)))
        val sheet = advanced.sheet(engine.armorTable)
        val actor = ActorRuntimeState.fresh(sheet).withClassCounters(sheet)
        val spent = actor.copy(resources = actor.resources.map { if (it.pool == Pool.BARDIC_INSPIRATION) it.copy(left = 2) else it })
        return advanced.copy(actors = advanced.actors + ("p1" to spent))
    }
}
