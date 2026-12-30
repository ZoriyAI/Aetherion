package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRageSceneTest : CampaignRageFixtureTest() {
    private val line = HeroLine("p1", MoveKind.FREE, null, "Поднимаю край ворот.")
    private val plan = CampaignCheck(Skill.ATHLETICS, CheckAbility.STR, 12, "Ворота подняты.", "Створки не поддались.")
    private val rage = command(CampaignVerb.RAGE)

    @Test
    fun anExplicitChoiceBeforeStrengthCheckPersistsUntilEndOfNextAction() {
        val game = rageParty()
        val pending = game.copy(base = game.base.copy(pending = line, plan = plan))
        assertEquals(true, pending.publicView(battle)["canRage"])
        val active = pending.startSceneRage(rage, battle).settleRage(pending, rage)
        assertEquals(pending.base, active.base)
        assertThrows(IllegalArgumentException::class.java) { active.startSceneRage(rage, battle) }
        assertEquals(active, CampaignDelta.decodeCurrent(trialJson.writeValueAsString(active)))
        val history = trialJson.createObjectNode()
        CampaignDelta.apply(history, CampaignDelta.encode(null, pending))
        CampaignDelta.apply(history, CampaignDelta.encode(pending, active))
        assertEquals(active, CampaignDelta.decodeHistory(history))
        val resolved = check(active)
        assertEquals(RuntimeRage(1, 2, 2), resolved.actor().rageClock)
        assertEquals(1, resolved.actor().left(Pool.RAGE))
        val later = resolved.settleRage(resolved, command(CampaignVerb.CONTINUE))
        assertEquals(resolved.actors, later.actors)
        val again = later.copy(base = later.base.copy(pending = line, plan = plan, lastRoll = null))
        assertNull(check(again).actor().rageClock)
    }

    @Test
    fun inactiveHeroImagesAreIdenticalInSnapshotsAndEventDeltasEvenAfterTheEffectEnds() {
        val game = rageParty()
        val active = game.startSceneRage(rage, battle)
        val ended = active.copy(minute = 1).settleRage(active, command(CampaignVerb.CONFIRM))
        val history = trialJson.createObjectNode()
        var before: CampaignSessionV2? = null
        for (state in listOf(game, active, ended)) {
            val encoded = CampaignDelta.encodeCurrent(state)
            val actors = trialJson.readTree(encoded).path("actors")
            CampaignDelta.apply(history, CampaignDelta.encode(before, state))
            assertEquals(history.path("actors"), actors)
            val hero = CampaignObjects.changes(null, state).single { it.key == "hero:p1" }
            assertEquals(actors.path("p1"), trialJson.readTree(requireNotNull(hero.state)).path("actor"))
            assertEquals(state == active, actors.path("p1").has("rageClock"))
            assertFalse(actors.path("p2").has("rageClock"))
            assertEquals(state, CampaignDelta.decodeCurrent(encoded))
            assertEquals(state, CampaignDelta.decodeHistory(history))
            before = state
        }
    }

    @Test
    fun explicitSceneExtensionRestoresTheNextActionWindowWithoutSpendingAnotherUse() {
        val game = rageParty()
        val active = game.startSceneRage(rage, battle)
        val rolled = check(active.copy(base = active.base.copy(pending = line, plan = plan)))
        val extend = command(CampaignVerb.EXTEND_RAGE)
        assertEquals(true, rolled.publicView(battle)["canExtendRage"])
        val longer = rolled.startSceneRage(extend, battle).settleRage(rolled, extend)
        assertEquals(BattleOrder.EXTEND_RAGE, longer.rageReceipt)
        assertEquals(RuntimeRage(1, 2, 3), longer.actor().rageClock)
        assertEquals(1, longer.actor().left(Pool.RAGE))
        assertThrows(IllegalArgumentException::class.java) { longer.startSceneRage(extend, battle) }
        assertEquals(longer, CampaignDelta.decodeCurrent(trialJson.writeValueAsString(longer)))
    }

    @Test
    fun earlyVictoryDoesNotConsumeAnotherRoundByRoundingUpToMinutes() {
        val initial = rageParty(ability = "STR")
        val game = initial.copy(base = initial.record(line, "Начался бой.", "Ворота перекрыты."))
        val opening = beginRageParty(game)
        val active = battle.group.act(game, opening, "RAGE")
        val fighting = game.withParty(active)
        faces.addAll(listOf(15, 4))
        val won = battle.group.act(game, active, "WEAPON:resident:opening")
        assertEquals(EncounterResult.NPC_DOWN, won.outcome)
        assertEquals(1, won.frame.order.round)
        val after = fighting.withParty(won).settleRage(fighting, command(CampaignVerb.BATTLE))
        assertEquals(1L, after.minute)
        assertEquals(RuntimeRage(1, 2, 2), after.actors.getValue("p1").rageClock)
        assertEquals(1, after.actors.getValue("p1").left(Pool.RAGE))
        val restored = CampaignDelta.decodeCurrent(trialJson.writeValueAsString(after))
        assertEquals(true, restored.publicView(battle)["canExtendRage"])
        faces.addAll(listOf(20, 1))
        val next = battle.start(restored.sheet(battle.armorTable, "p1"), restored.actors.getValue("p1"), 30, opponent = ResidentKey.SECOND)
        assertTrue("EXTEND_RAGE" in next.legal())
        assertFalse("RAGE" in next.legal())
    }

    @Test
    fun onlyAnUnresolvedStrengthCheckCanStartRageBetweenDecisions() {
        val game = rageParty()
        val other = game.copy(base = game.base.copy(pending = line, plan = plan.copy(ability = CheckAbility.DEX)))
        assertFalse("canRage" in other.publicView(battle))
        assertThrows(IllegalArgumentException::class.java) { other.startSceneRage(rage, battle) }
        val active = game.startSceneRage(rage, battle)
        val later = active.copy(minute = 1).settleRage(active, command(CampaignVerb.CONFIRM))
        assertNull(later.actor().rageClock)
        assertEquals(1, later.actor().left(Pool.RAGE))
    }

    private fun command(verb: CampaignVerb) = CampaignCommand("d".repeat(32), 0, "p1", verb, trialJson.createObjectNode())

    private fun check(game: CampaignSessionV2): CampaignSessionV2 {
        val dice = ArrayDeque(listOf(3, 17))
        val result = game.attemptCheck(game.sheet(battle.armorTable), catalog, DicePort { dice.removeFirst() })
        assertEquals(listOf(3, 17), result.base.lastRoll?.dice)
        assertEquals(17, result.base.lastRoll?.roll)
        return result.settleRage(game, command(CampaignVerb.ROLL))
    }
}
