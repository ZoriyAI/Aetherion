package ai.aetherion.rules

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

internal class ChampionAthleteTest {
    private val f = TimedMasteryFixture

    @Test
    fun `champion initiative rolls twice and surprise cancels its advantage`() {
        val state = f.state()
        val initial = state.replace(state.fighters.getValue(f.first).copy(champion = true))
        val entries = initial.fighters.keys.map { InitiativeEntry(it, 0) }
        val faces = ArrayDeque(listOf(2, 18, 10, 9))
        val order = TurnOrder.roll(entries, initial, DicePort { faces.removeFirst() })
        assertEquals(18, order.entries.single { it.actor == f.first }.face)
        assertEquals(0, faces.size)
        val canceled = ArrayDeque(listOf(7, 10, 9))
        val surprise = entries.map { it.copy(surprised = it.id == f.first) }
        val surprised = TurnOrder.roll(surprise, initial, DicePort { canceled.removeFirst() })
        assertEquals(7, surprised.entries.single { it.actor == f.first }.face)
        assertEquals(0, canceled.size)
    }

    @Test
    fun `athlete check advantage requires both strength and athletics`() {
        for (skill in Skill.entries) {
            for (ability in CheckAbility.entries) {
                checkAthleteModifiers(skill, ability)
            }
        }
    }

    private fun checkAthleteModifiers(skill: Skill, ability: CheckAbility) {
        val expected = if (skill == Skill.ATHLETICS && ability == CheckAbility.STR) listOf(Modifier.Advantage) else emptyList()
        assertEquals(expected, FighterChampion.checkModifiers(true, skill, ability))
        assertEquals(emptyList<Modifier>(), FighterChampion.checkModifiers(false, skill, ability))
    }
}
