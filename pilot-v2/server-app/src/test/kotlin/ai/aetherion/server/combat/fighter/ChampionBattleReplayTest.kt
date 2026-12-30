package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmorTable
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ChampionBattleReplayTest : CombatFixture() {
    private val input = characterInput(ClassBasis.FIGHTER).copy(strength = 10, dexterity = 10, armor = null, shield = false)
    private val identity = TrialHero("p1", "Chosen hero", ClassBasis.FIGHTER, "Different world")

    private fun sheet(champion: Boolean): CharacterSheet {
        val first = input.build(identity)
        val levelTwo = LevelGain(null, LevelGain.fixedGain(first))
        val gain = if (champion) {
            levelTwo.copy(third = ThirdLevelGain(null, LevelGain.fixedGain(first), HeroSubclass.CHAMPION))
        } else {
            levelTwo
        }
        val club = HeldWeapon(identity.seat, "item:" + "c".repeat(32), "weapon:club", "STR")
        return input.build(identity, HeroArmorTable.load(catalog), held = club, gain = gain)
    }

    @Test
    fun `champion initiative and weapon critical survive journal serialization and replay`() {
        val sheet = sheet(true)
        val battle = CampaignBattle(
            catalog,
            DicePort { die ->
                thrown.add(die.value)
                faces.removeFirst()
            },
        )
        faces.addAll(listOf(2, 20, 1, 19, 3, 4))
        val initial = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
        assertEquals("p1", initial.next)
        assertEquals(listOf(2, 20, 1), initial.journal.initiative.map { it.result })
        val result = battle.act(sheet, initial.journal, BattleOrder.WEAPON)
        assertEquals(true, result.view["hit"])
        assertEquals(7, result.view["damage"])
        assertEquals(listOf(20, 4, 4), result.journal.decisions.last().rolls.map { it.sides })
        val saved = trialJson.writeValueAsBytes(result.journal)
        val restored = trialJson.readValue(saved, BattleJournal::class.java)
        assertEquals(result, battle.resume(sheet, restored))
        assertEquals(listOf(20, 20, 20, 20, 4, 4), thrown)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun `second level retains one initiative die and no critical on nineteen`() {
        val sheet = sheet(false)
        val battle = CampaignBattle(catalog, DicePort { faces.removeFirst() })
        faces.addAll(listOf(20, 1, 19, 3))
        val initial = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
        assertEquals(2, initial.journal.initiative.size)
        val result = battle.act(sheet, initial.journal, BattleOrder.WEAPON)
        assertEquals(true, result.view["hit"])
        assertEquals(3, result.view["damage"])
        assertEquals(listOf(20, 4), result.journal.decisions.last().rolls.map { it.sides })
        assertEquals(result, battle.resume(sheet, result.journal))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun `champion opportunity critical is preserved across pending window replay`() {
        val sheet = sheet(true)
        val battle = CampaignBattle(catalog, DicePort { faces.removeFirst() })
        faces.addAll(listOf(20, 20, 1, 19, 1, 2))
        val start = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
        val npc = battle.act(sheet, start.journal, BattleOrder.END_TURN)
        val pending = battle.act(sheet, npc.journal, BattleOrder.RETREAT)
        assertTrue(pending.reaction)
        assertEquals(pending, battle.resume(sheet, pending.journal))
        val moved = battle.act(sheet, pending.journal, BattleOrder.ACCEPT_WEAPON)
        assertEquals(true, moved.view["hit"])
        assertEquals(3, moved.view["damage"])
        assertEquals(listOf(20, 4, 4), moved.journal.decisions.last().rolls.map { it.sides })
        assertEquals(moved, battle.resume(sheet, moved.journal))
        assertTrue(faces.isEmpty())
    }
}
