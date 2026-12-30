package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmor
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.nio.file.Path

/** The group and duel paths must capture the same earned class speed at initiative and preserve it on replay. */
internal class FifthPartyMovementTest : CampaignPartyFixture() {
    private val ruleCatalog by lazy {
        SqliteCatalogAdapter(Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite"), expectedCatalogHash())
    }
    private val engine by lazy { CampaignBattle(ruleCatalog, DicePort { faces.removeFirst() }) }

    @AfterEach
    fun closeRuleCatalog() = ruleCatalog.close()

    @Test
    fun fifthLevelClassSpeedIsRecordedForTheGroupWithoutBeingAppliedAgainOnResume() {
        assemble()
        val initial = saved()
        checkSpeed(initial, ClassBasis.BARBARIAN, HeroArmor.HALF_PLATE, true, 45)
        checkSpeed(initial, ClassBasis.BARBARIAN, HeroArmor.CHAIN_MAIL, false, 35)
        checkSpeed(initial, ClassBasis.MONK, null, false, 45)
        checkSpeed(initial, ClassBasis.MONK, null, true, 35)
    }

    private fun checkSpeed(initial: CampaignSessionV2, basis: ClassBasis, armor: HeroArmor?, shield: Boolean, expected: Int) {
        val game = initial.withFeatureHero(basis, armor, shield)
        val challenge = PartyChallenge(
            listOf(PartyHero(game.actors.getValue("p1"), 35), PartyHero(game.actors.getValue("p2"), 30)),
            listOf(ResidentKey.OPENING),
        )
        val rolls = if (game.sheet(engine.armorTable).armorProfile.untrainedArmor) listOf(20, 20, 10, 1) else listOf(20, 10, 1)
        faces.addAll(rolls)
        val started = engine.group.start(game, challenge)
        assertEquals(expected, started.journal.challenge.heroes.first().speed)
        assertEquals(expected.toDouble(), started.actors.getValue("p1").movementLeft)
        val replayed = engine.group.resume(game, started.journal)
        assertEquals(started.frame, replayed.frame)
        assertEquals(started.actors, replayed.actors)
    }

    private fun CampaignSessionV2.withFeatureHero(basis: ClassBasis, armor: HeroArmor?, shield: Boolean): CampaignSessionV2 {
        val heroes = base.story.group.heroes.map { if (it.seat == "p1") it.copy(basis = basis) else it }
        val group = base.story.group.copy(heroes = heroes)
        val base = base.copy(
            story = base.story.copy(group = group),
            sheets = base.sheets + ("p1" to characterInput(basis).copy(armor = armor, shield = shield)),
        )
        val advanced = copy(base = base, growth = CampaignGrowth(gains = mapOf("p1" to fifthFeatureGain(basis))))
        val sheet = advanced.sheet(engine.armorTable)
        return advanced.copy(actors = advanced.actors + ("p1" to ActorRuntimeState.fresh(sheet)))
    }
}
