package ai.aetherion.server

import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

internal class ThirdLevelLifeHealingTest : CampaignCastingFixtureTest() {
    @Test
    fun healingWordAddsDiscipleOfLifeOnlyForTheLifeClericAndPaysOnlyFirstCircle() {
        checkWord(ClassBasis.CLERIC, 10)
        checkWord(ClassBasis.DRUID, 7)
        assertEquals(listOf(4, 4, 4, 4), thrown)
    }

    private fun checkWord(basis: ClassBasis, healed: Int) {
        val sheet = thirdCaster(basis, CampaignSpell.valueOf("HEALING_WORD"))
        val before = thirdFrame(sheet).withUnit(fighter(target, 1))
        faces.addAll(listOf(1, 2))
        val after = casting.perform(CampaignSpell.valueOf("HEALING_WORD"), sheet, before, target, enemies, engine)
        assertEquals(healed, after.healed)
        assertEquals(1 + healed, after.state.fighters.getValue(target).actor.hp.value)
        val caster = after.state.fighters.getValue(sheet.hero)
        assertEquals(listOf(1, 0), caster.actor.slots.map { it.used.value })
        assertEquals(1, caster.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(0, caster.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
    }

    @Test
    fun campaignCureWoundsAppliesLifeBonusToSelfAndAnotherCreatureAndClampsAtMaximum() {
        val sheet = thirdCaster(ClassBasis.CLERIC, CampaignSpell.valueOf("HEALING_WORD"), preparedCure = true)
        val before = thirdFrame(sheet).withUnit(fighter(target, 1))
        val cure = CampaignBattleCure(catalog)
        faces.addAll(listOf(3, 4))
        val after = cure.perform(sheet, before, engine, target)
        assertEquals(14, after.healed)
        assertEquals(15, after.state.fighters.getValue(target).actor.hp.value)
        assertEquals(listOf(1, 0), after.state.fighters.getValue(sheet.hero).actor.slots.map { it.used.value })
        val hurt = ActorRuntimeState.fresh(sheet).copy(currentHp = sheet.maximumHp.value - 2)
        val self = before.withUnit(hurt.toCombatant(sheet))
        faces.addAll(listOf(1, 1))
        val clamped = cure.perform(sheet, self, engine)
        assertEquals(2, clamped.healed)
        assertEquals(sheet.maximumHp, clamped.state.fighters.getValue(sheet.hero).actor.hp)
        assertEquals(listOf(8, 8, 8, 8), thrown)
    }
}
