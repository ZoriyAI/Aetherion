package ai.aetherion.server

import ai.aetherion.rules.Attitude
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Reception
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class InfluenceMindBattleTest : CampaignCureFixture() {
    private val terms = InfluenceTerms(ResidentKey.OPENING, true, Reception.HESITANT, Attitude.INDIFFERENT, Skill.PERSUASION)

    private fun veteran(basis: ClassBasis = ClassBasis.FIGHTER, advanced: Boolean = true): CharacterSheet {
        val input = characterInput(basis).copy(charisma = 10, armor = null, shield = false)
        val hero = TrialHero("p1", "Independent speaker", basis, "Another setting")
        val first = input.build(hero, battle.armorTable)
        return input.build(hero, battle.armorTable, gain = if (advanced) LevelGain(null, LevelGain.fixedGain(first)) else null)
    }

    private fun failed(sheet: CharacterSheet, terms: InfluenceTerms = this.terms): BattleOutcome {
        val start = begin(sheet)
        faces.add(10)
        return battle.act(sheet, start.journal, BattleOrder.INFLUENCE, terms)
    }

    @Test
    fun exactThresholdAddsOneRecordedD10PreservesOriginalCheckAndEndsDuelPeace() {
        val sheet = veteran()
        val failed = failed(sheet)
        val original = requireNotNull(failed.frame.state.test)
        assertEquals(10, original.total)
        assertFalse(original.success)
        assertFalse("INFLUENCE_MIND" in (failed.view["legal"] as List<*>))
        faces.add(5)
        val improved = battle.act(sheet, failed.journal, BattleOrder.INFLUENCE_MIND, terms)
        assertEquals(original.copy(total = 15, success = true), improved.frame.state.test)
        assertEquals(listOf(ThrownFace(10, 5)), improved.journal.decisions.last().rolls)
        assertEquals(failed.journal.decisions, improved.journal.decisions.dropLast(1))
        assertEquals(0, improved.actor.left(Pool.ACTION))
        assertEquals(1, improved.actor.left(Pool.BONUS_ACTION))
        assertEquals(1, improved.actor.left(Pool.REACTION))
        assertEquals(1, improved.actor.left(Pool.SECOND_WIND))
        assertEquals(failed.actor.currentHp, improved.actor.currentHp)
        assertTrue(improved.ended)
        assertEquals("TRUCE", improved.view["outcome"])
        val saved = trialJson.readValue(trialJson.writeValueAsBytes(improved.journal), BattleJournal::class.java)
        val count = thrown.toList()
        assertEquals(improved, battle.resume(sheet, saved))
        assertEquals(count, thrown)
    }

    @Test
    fun remainingFailureKeepsStockAndCannotBeBoostedAgainOrAfterAnotherOrder() {
        val sheet = veteran()
        val failed = failed(sheet, terms.copy(ceasefire = false))
        faces.add(4)
        val improved = battle.act(sheet, failed.journal, BattleOrder.INFLUENCE_MIND, terms.copy(ceasefire = false))
        assertEquals(14, improved.frame.state.test?.total)
        assertFalse(requireNotNull(improved.frame.state.test).success)
        assertFalse(improved.ended)
        assertEquals(failed.actor.resources, improved.actor.resources)
        assertEquals(improved, battle.resume(sheet, improved.journal))
        val count = thrown.toList()
        assertThrows(IllegalArgumentException::class.java) {
            battle.act(sheet, improved.journal, BattleOrder.INFLUENCE_MIND, terms.copy(ceasefire = false))
        }
        val delayed = battle.act(sheet, failed.journal, BattleOrder.END_TURN).journal
        assertThrows(IllegalArgumentException::class.java) {
            battle.act(sheet, delayed, BattleOrder.INFLUENCE_MIND, terms.copy(ceasefire = false))
        }
        assertEquals(count, thrown)
    }

    @Test
    fun alteredTermsMissingTermsBadDiceAndWrongPredecessorRejectDuringActAndReplay() {
        val sheet = veteran()
        val failed = failed(sheet)
        val alternatives = listOf(
            terms.copy(ceasefire = false),
            terms.copy(recipient = ResidentKey.SECOND),
            terms.copy(reception = Reception.WILLING),
            terms.copy(attitude = Attitude.FRIENDLY),
            terms.copy(skill = Skill.DECEPTION),
        )
        alternatives.forEach { changed ->
            assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, failed.journal, BattleOrder.INFLUENCE_MIND, changed) }
        }
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, failed.journal, BattleOrder.INFLUENCE_MIND) }
        val step = BattleDecision(BattleOrder.INFLUENCE_MIND, listOf(ThrownFace(10, 5)), terms)
        val log = failed.journal.copy(decisions = failed.journal.decisions + step)
        val corruptions = alternatives.map { changed ->
            log.copy(decisions = failed.journal.decisions + step.copy(influence = changed))
        } + listOf(
            log.copy(decisions = log.decisions + step),
            log.copy(decisions = listOf(step)),
            log.copy(decisions = failed.journal.decisions + step.copy(rolls = listOf(ThrownFace(20, 5)))),
            log.copy(decisions = failed.journal.decisions + step.copy(rolls = listOf(ThrownFace(10, 5), ThrownFace(10, 5)))),
        )
        corruptions.forEach { assertThrows(IllegalArgumentException::class.java) { battle.resume(sheet, it) } }
        assertEquals(listOf(20, 20, 20), thrown)
    }

    @Test
    fun noBoostForFirstLevelNonFighterSuccessReceptionOrAutomaticFailure() {
        for (sheet in listOf(veteran(advanced = false), veteran(ClassBasis.BARD))) {
            val failed = failed(sheet)
            assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, failed.journal, BattleOrder.INFLUENCE_MIND, terms) }
        }
        val sheet = veteran()
        for (reception in listOf(Reception.WILLING, Reception.UNWILLING)) {
            val start = begin(sheet)
            val selected = terms.copy(ceasefire = false, reception = reception)
            val noRoll = battle.act(sheet, start.journal, BattleOrder.INFLUENCE, selected)
            assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, noRoll.journal, BattleOrder.INFLUENCE_MIND, selected) }
        }
        val start = begin(sheet)
        faces.add(20)
        val success = battle.act(sheet, start.journal, BattleOrder.INFLUENCE, terms.copy(ceasefire = false))
        assertThrows(IllegalArgumentException::class.java) {
            battle.act(sheet, success.journal, BattleOrder.INFLUENCE_MIND, terms.copy(ceasefire = false))
        }
        val failed = failed(sheet)
        val test = requireNotNull(failed.frame.state.test)
        val automatic = failed.frame.copy(state = failed.frame.state.copy(test = test.copy(automaticFailure = true)))
        assertThrows(IllegalArgumentException::class.java) {
            automatic.influenceMind(sheet, terms, test.trigger.target) { error("No die") }
        }
        val unable = failed.frame.state.fighters.getValue(sheet.hero).tweaked(conditions = setOf(Condition.INCAPACITATED))
        val blocked = failed.frame.copy(state = failed.frame.state.copy(fighters = failed.frame.state.fighters + (sheet.hero to unable)))
        assertThrows(IllegalArgumentException::class.java) { blocked.influenceMind(sheet, terms, test.trigger.target) { error("No die") } }
    }

    private fun ActorRuntimeState.left(pool: Pool) = resources.single { it.pool == pool }.left
}
