package ai.aetherion.server

import ai.aetherion.domain.Cover
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.SightLine
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

internal class PartyBattleActionsArmorTest : PartyBattleActionsFixture() {
    @Test
    fun untrainedArmorUsesExistingDisadvantageAndClearsTemporaryModifier() {
        val armored = sheet("p1", ClassBasis.BARD, armor = HeroArmor.PLATE)
        faces.addAll(listOf(15, 2))
        val result = actions(armored).apply(frame(armored), "STRIKE:resident:opening")
        assertFalse(requireNotNull(result.hit))
        assertEquals(0, result.damage)
        assertEquals(profile.maximumHp, result.state.fighters.getValue(firstResident).actor.hp.value)
        assertEquals(emptyMap<Any, Any>(), result.state.fighters.getValue(armored.hero).modifiers)
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun actualTargetLineSuppliesCoverToCombatEngine() {
        val start = frame().let {
            it.copy(state = it.state.copy(lines = it.state.lines + ((caster.hero to firstResident) to SightLine(Cover.HALF, false))))
        }
        faces.add(9)
        val result = actions().apply(start, "STRIKE:resident:opening")
        assertFalse(requireNotNull(result.hit))
        assertEquals(0, result.damage)
        assertEquals(listOf(20), thrown)
    }
}
