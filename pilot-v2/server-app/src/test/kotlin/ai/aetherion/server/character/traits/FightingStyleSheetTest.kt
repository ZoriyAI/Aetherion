package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class FightingStyleSheetTest {
    private val fixtureTable by lazy {
        val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(path, expectedCatalogHash()).use { HeroArmorTable.load(it) }
    }

    @Test
    fun defenseAddsOneForEverySuitButNeverForAShieldAlone() {
        val input = characterInput(ClassBasis.FIGHTER)
        for (armor in HeroArmor.entries.filter { it != HeroArmor.SHIELD } + listOf(null)) {
            for (shield in listOf(false, true)) {
                val original = input.copy(armor = armor, shield = shield)
                val styled = original.copy(fightingStyle = FightingStyle.DEFENSE)
                assertEquals(
                    original.build(hero(ClassBasis.FIGHTER)).armorClass.value + if (armor == null) 0 else 1,
                    styled.build(hero(ClassBasis.FIGHTER)).armorClass.value,
                    "$armor / shield=$shield",
                )
            }
        }
    }

    @Test
    fun choiceIsExplicitClosedAndRestrictedToItsClassLevel() {
        for (basis in ClassBasis.entries.filter { it != ClassBasis.FIGHTER }) {
            assertThrows(IllegalArgumentException::class.java) {
                characterInput(basis).copy(fightingStyle = FightingStyle.DEFENSE).build(hero(basis))
            }
        }
        val input = characterInput(ClassBasis.FIGHTER)
        val encoded = trialJson.writeValueAsString(input)
        assertFalse(trialJson.readTree(encoded).has("fightingStyle"))
        assertEquals(input, trialJson.readValue(encoded, CharacterSheetInput::class.java))
        for (bad in listOf("null", "\"\"", "0", "\"ARCHERY\"")) {
            val candidate = encoded.dropLast(1) + ",\"fightingStyle\":$bad}"
            assertThrows(Exception::class.java) { trialJson.readValue(candidate, CharacterSheetInput::class.java) }
        }
    }

    @Test
    fun growthKeepsTheInitialSheetImmutableAndRecordsOnlyAnExplicitChoice() {
        val input = characterInput(ClassBasis.FIGHTER).copy(fightingStyle = FightingStyle.DEFENSE)
        val first = input.build(hero(ClassBasis.FIGHTER))
        val inherited = LevelGain.award(first, false, DicePort { error("fixed gain never rolls") })
        assertEquals(FightingStyle.DEFENSE, input.build(hero(ClassBasis.FIGHTER), fixtureTable, gain = inherited).fightingStyle)
        assertFalse(trialJson.readTree(trialJson.writeValueAsString(inherited)).has("fightingStyle"))
        val switched = inherited.copy(fightingStyle = FightingStyle.GREAT_WEAPON_FIGHTING)
        val second = input.build(hero(ClassBasis.FIGHTER), fixtureTable, gain = switched)
        assertEquals(FightingStyle.GREAT_WEAPON_FIGHTING, second.fightingStyle)
        assertEquals(first.armorClass.value - 1, second.armorClass.value)
        val actor = ActorRuntimeState.fresh(first).copy(
            currentHp = first.maximumHp.value - 3,
            maxHp = first.maximumHp.value - 1,
            tempHp = 7,
            resources = ActorRuntimeState.fresh(first).resources.map { it.copy(left = 0) },
            availableHitDice = emptyList(),
            movementLeft = 5.0,
            lastLongRest = 80,
        )
        val grown = switched.apply(first, actor)
        assertEquals(actor.maxHp - actor.currentHp, grown.maxHp - grown.currentHp)
        assertEquals(second.armorClass.value, grown.armorClass)
        assertEquals(actor.resources + RuntimePool(Pool.ACTION_SURGE, 1, 1), grown.resources)
        assertEquals(actor.tempHp, grown.tempHp)
        assertEquals(actor.movementLeft, grown.movementLeft)
        assertEquals(actor.lastLongRest, grown.lastLongRest)
        assertEquals(second.maximumHp.value - 1, grown.maxHp)
        assertEquals(FightingStyle.DEFENSE, input.fightingStyle)
        assertEquals(inherited, trialJson.readValue(trialJson.writeValueAsString(inherited), LevelGain::class.java))
    }

    @Test
    fun advancementJsonKeepsLegacyBytesAndRejectsPresentInvalidStyles() {
        val legacy = """{"face":null,"gain":8}"""
        val old = trialJson.readValue(legacy, LevelGain::class.java)
        assertEquals(legacy, trialJson.writeValueAsString(old))
        for (bad in listOf("null", "\"\"", "0", "\"ARCHERY\"", "true")) {
            assertThrows(Exception::class.java) {
                trialJson.readValue(legacy.dropLast(1) + ",\"fightingStyle\":$bad}", LevelGain::class.java)
            }
        }
        val chosen = old.copy(fightingStyle = FightingStyle.GREAT_WEAPON_FIGHTING)
        assertEquals(chosen, trialJson.readValue(trialJson.writeValueAsString(chosen), LevelGain::class.java))
    }
}
