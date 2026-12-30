package ai.aetherion.server

import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class VersatileCatalogPlayTest : CombatFixture() {
    // SRD 5.2.1 p91. Keep this independent oracle out of production admission.
    private val weapons = mapOf(
        "quarterstaff" to 8,
        "spear" to 8,
        "battleaxe" to 10,
        "longsword" to 10,
        "trident" to 10,
        "warhammer" to 10,
        "war-pick" to 10,
    ).mapKeys { "weapon:" + it.key }

    @Test
    fun onlyReviewedVersatileMeleeWeaponsWithAFreeHandOfferBothGrips() {
        val battle = CampaignBattle(catalog, DicePort { 10 })
        val ids = battle.weapons.forSale()
        assertEquals(19, ids.size)
        for (shield in listOf(false, true)) {
            val candidates = ids.filter { id ->
                val sheet = sheet(battle, id, shield)
                val start = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
                val orders = start.view.getValue("legal") as List<*>
                assertTrue("WEAPON" in orders)
                "WEAPON_2H" in orders
            }.toSet()
            assertEquals(if (shield) emptySet() else weapons.keys, candidates)
        }
    }

    @Test
    fun occupyingHandsIsNotProofThatAnAttackIsSupported() {
        val battle = CampaignBattle(catalog, DicePort { 10 })
        val sheet = sheet(battle, "weapon:greatsword", false)
        val start = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
        val orders = start.view.getValue("legal") as List<*>
        assertTrue("STRIKE" in orders)
        assertTrue("WEAPON" !in orders && "WEAPON_2H" !in orders)
    }

    @Test
    fun bothModesUseTheReviewedDieAndReplayWithNoMoreDice() {
        for ((id, sides) in weapons) {
            val dice = mutableListOf<Int>()
            val port = DicePort { die ->
                dice.add(die.value)
                if (die.value == 20) 12 else 1
            }
            val battle = CampaignBattle(catalog, port)
            val sheet = sheet(battle, id, false)
            val start = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
            for ((key, die) in listOf("WEAPON" to sides - 2, "WEAPON_2H" to sides)) {
                val hit = battle.act(sheet, start.journal, BattleOrder.valueOf(key))
                assertEquals(listOf(20, die), dice.takeLast(2), id)
                val count = dice.size
                assertEquals(hit, battle.resume(sheet, hit.journal))
                assertEquals(count, dice.size)
            }
        }
    }

    private fun sheet(battle: CampaignBattle, id: String, shield: Boolean): CharacterSheet {
        val held = HeldWeapon("p1", "item:" + "b".repeat(32), id, "STR")
        return characterInput(ClassBasis.FIGHTER).copy(dexterity = 12, shield = shield).build(
            TrialHero("p1", "Соль", ClassBasis.FIGHTER, "Другое время"),
            battle.armorTable,
            held,
        )
    }
}
