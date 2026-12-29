package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.CharacterSheetDefense
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

private val noDice = DicePort { error("An ineligible or fixed choice must not roll") }
private val pairs = CheckAbility.entries.flatMapIndexed { index, first ->
    CheckAbility.entries.drop(index).map { second -> listOf(first, second) }
}
private val actions = setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)

internal class FourthLevelGainTest {
    @Test
    fun everyClassAbilityPairAndLegalHpChoicePreservesWoundsAndSpentBalances() {
        ClassBasis.entries.forEach(::checkClass)
    }

    private fun checkClass(basis: ClassBasis) {
        val old = thirdReceipt { growthSheet(basis, it) }
        val sheet = growthSheet(basis, old)
        val before = spent(sheet)
        for (abilities in pairs) {
            for (face in listOf<Int?>(null) + (1..sheet.hitDie.value).toList()) {
                checkChoice(sheet, before, old, abilities, face)
            }
        }
    }

    private fun checkChoice(sheet: CharacterSheet, before: ActorRuntimeState, old: LevelGain, abilities: List<CheckAbility>, face: Int?) {
        var rolls = 0
        val award = FourthLevelGain.award(
            sheet,
            abilities,
            face != null,
            DicePort {
                rolls++
                requireNotNull(face)
            },
        )
        val advanced = growthSheet(sheet.basis, old.copy(fourth = award))
        val after = award.apply(sheet, before)
        val conChange = advanced.abilityModifier(CheckAbility.CON) - sheet.abilityModifier(CheckAbility.CON)
        val ordinary = maxOf(1, (face ?: (sheet.hitDie.value / 2 + 1)) + sheet.abilityModifier(CheckAbility.CON))
        val expectedGain = ordinary + sheet.hpPerLevel + 4 * conChange + if (sheet.basis == ClassBasis.SORCERER) 1 else 0
        val context = "${sheet.basis} $abilities face=$face"
        assertEquals(expectedGain, award.gain, context)
        assertEquals(face, award.face, context)
        assertEquals(if (face == null) 0 else 1, rolls, context)
        assertEquals(4, advanced.level.value, context)
        for (ability in CheckAbility.entries) {
            assertEquals(score(sheet, ability) + abilities.count { it == ability }, score(advanced, ability), "$context $ability")
        }
        assertEquals(sheet.proficiencyBonus, advanced.proficiencyBonus, context)
        assertEquals(advanced.maximumHp.value - 1, after.maxHp, context)
        assertEquals(advanced.armorClass.value, after.armorClass, context)
        assertEquals(before.availableHitDice + sheet.hitDie.value, after.availableHitDice, context)
        assertEquals(CharacterLevelSlots.forSheet(advanced), after.slots.map { it.copy(used = 0) }, context)
        preserved(before, after, context)
        after.toCombatant(advanced)
    }

    private fun preserved(before: ActorRuntimeState, after: ActorRuntimeState, context: String) {
        assertEquals(before.maxHp - before.currentHp, after.maxHp - after.currentHp, context)
        assertEquals(before.slots.map { it.used }, after.slots.map { it.used }, context)
        assertEquals(before.resources.filter { it.pool in actions }, after.resources.filter { it.pool in actions }, context)
        for (pool in before.resources.filter { it.pool !in actions }) {
            val stock = after.resources.single { it.pool == pool.pool }
            assertEquals(pool.maximum - pool.left, stock.maximum - stock.left, "$context ${pool.pool}")
        }
        assertEquals(before.tempHp, after.tempHp, context)
        assertEquals(before.conditions, after.conditions, context)
        assertEquals(before.point, after.point, context)
        assertEquals(before.movementLeft, after.movementLeft, context)
        assertEquals(before.lastLongRest, after.lastLongRest, context)
    }
}

internal class FourthLevelSpecialCasesTest {

    @Test
    fun dwarfLowRollReceivesFourRetroactiveConstitutionHpAndDraconicReceivesOneMore() {
        for (basis in ClassBasis.entries) {
            val old = thirdReceipt { growthSheet(basis, it, constitution = 1, species = HeroSpecies.DWARF) }
            val sheet = growthSheet(basis, old, constitution = 1, species = HeroSpecies.DWARF)
            val award = FourthLevelGain.award(sheet, listOf(CheckAbility.CON, CheckAbility.CON), true, DicePort { 1 })
            assertEquals(6 + if (basis == ClassBasis.SORCERER) 1 else 0, award.gain, basis.name)
            val advanced = growthSheet(basis, old.copy(fourth = award), constitution = 1, species = HeroSpecies.DWARF)
            val after = award.apply(sheet, ActorRuntimeState.fresh(sheet))
            assertEquals(advanced.maximumHp.value, after.maxHp, basis.name)
            assertEquals(after.maxHp, after.currentHp, basis.name)
            assertEquals(3, advanced.scores.constitution.value, basis.name)
        }
    }

    @Test
    fun bardCharismaCapacityAndFighterSecondWindGrowWithoutRestoringSpentUses() {
        for (basis in listOf(ClassBasis.BARD, ClassBasis.FIGHTER)) {
            val input = characterInput(basis).copy(charisma = 14)
            val old = thirdReceipt { customSheet(basis, input, it) }
            val sheet = customSheet(basis, input, old)
            val before = spent(sheet)
            val award = FourthLevelGain.award(sheet, listOf(CheckAbility.CHA, CheckAbility.CHA), false, noDice)
            val advanced = customSheet(basis, input, old.copy(fourth = award))
            val after = award.apply(sheet, before)
            val pool = if (basis == ClassBasis.BARD) Pool.BARDIC_INSPIRATION else Pool.SECOND_WIND
            assertEquals(RuntimePool(pool, 0, 2), before.resources.single { it.pool == pool })
            assertEquals(RuntimePool(pool, 1, 3), after.resources.single { it.pool == pool })
            val reopened = trialJson.readValue(trialJson.writeValueAsBytes(after), ActorRuntimeState::class.java)
            assertEquals(after, reopened)
            assertEquals(after.resources, reopened.withClassCounters(advanced).resources)
        }
    }

    @Test
    fun unarmoredDefenseUsesImprovedDexterityConstitutionWisdomAndDraconicCharisma() {
        val cases = listOf(
            Triple(ClassBasis.BARBARIAN, CharacterSheetDefense.BARBARIAN, listOf(CheckAbility.DEX, CheckAbility.CON)),
            Triple(ClassBasis.MONK, CharacterSheetDefense.MONK, listOf(CheckAbility.DEX, CheckAbility.WIS)),
            Triple(ClassBasis.SORCERER, CharacterSheetDefense.STANDARD, listOf(CheckAbility.DEX, CheckAbility.CHA)),
        )
        for ((basis, defense, abilities) in cases) {
            val input = characterInput(
                basis,
            ).copy(armor = null, shield = false, defense = defense, dexterity = 15, wisdom = 13, charisma = 15, constitution = 15)
            val old = thirdReceipt { customSheet(basis, input, it) }
            val sheet = customSheet(basis, input, old)
            val award = FourthLevelGain.award(sheet, abilities, false, noDice)
            val advanced = customSheet(basis, input, old.copy(fourth = award))
            val after = award.apply(sheet, spent(sheet))
            assertEquals(sheet.armorClass.value + 2, advanced.armorClass.value, basis.name)
            assertEquals(advanced.armorClass.value, after.armorClass, basis.name)
        }
    }
}

internal class FourthLevelEligibilityTest {
    @Test
    fun prematureLevelsRejectBeforeSampling() {
        val first = growthSheet(ClassBasis.FIGHTER)
        val second = growthSheet(ClassBasis.FIGHTER, LevelGain.award(first, false, noDice))
        for (premature in listOf(first, second)) {
            assertThrows(IllegalArgumentException::class.java) {
                FourthLevelGain.award(premature, listOf(CheckAbility.STR, CheckAbility.STR), true, noDice)
            }
        }
    }

    @Test
    fun malformedAndOverCapChoicesRejectBeforeSamplingAndExactlyTwentyIsAllowed() {
        val old = thirdReceipt { growthSheet(ClassBasis.FIGHTER, it, constitution = 19) }
        val sheet = growthSheet(ClassBasis.FIGHTER, old, constitution = 19)
        val invalid = listOf(
            emptyList(),
            listOf(CheckAbility.STR),
            List(3) { CheckAbility.STR },
            listOf(CheckAbility.CON, CheckAbility.STR),
            listOf(CheckAbility.CON, CheckAbility.CON),
        )
        for (abilities in invalid) {
            assertThrows(IllegalArgumentException::class.java) {
                FourthLevelGain.award(sheet, abilities, true, noDice)
            }
        }
        val legal = FourthLevelGain.award(sheet, listOf(CheckAbility.STR, CheckAbility.CON), false, noDice)
        val capped = growthSheet(ClassBasis.FIGHTER, old.copy(fourth = legal), constitution = 19)
        assertEquals(20, capped.scores.constitution.value)
        assertEquals(17, capped.scores.strength.value)
        val next = CampaignLevels.next(capped.level)
        assertEquals(5, next.value)
        assertThrows(IllegalArgumentException::class.java) { CampaignLevels.next(next) }
        assertThrows(IllegalArgumentException::class.java) {
            FourthLevelGain.award(capped, listOf(CheckAbility.STR, CheckAbility.STR), true, noDice)
        }
        assertThrows(IllegalArgumentException::class.java) { legal.apply(capped, ActorRuntimeState.fresh(capped)) }
    }

    @Test
    fun anAlreadyCappedAbilityCannotReceiveEvenOnePoint() {
        val input = characterInput(ClassBasis.FIGHTER).copy(strength = 20)
        val maxOld = thirdReceipt { customSheet(ClassBasis.FIGHTER, input, it) }
        val maxSheet = customSheet(ClassBasis.FIGHTER, input, maxOld)
        assertThrows(IllegalArgumentException::class.java) {
            FourthLevelGain.award(maxSheet, listOf(CheckAbility.STR, CheckAbility.DEX), true, noDice)
        }
    }
}

private fun score(sheet: CharacterSheet, ability: CheckAbility): Int = when (ability) {
    CheckAbility.STR -> sheet.scores.strength.value
    CheckAbility.DEX -> sheet.scores.dexterity.value
    CheckAbility.CON -> sheet.scores.constitution.value
    CheckAbility.INT -> sheet.scores.intelligence.value
    CheckAbility.WIS -> sheet.scores.wisdom.value
    CheckAbility.CHA -> sheet.scores.charisma.value
}

private fun thirdReceipt(sheet: (LevelGain?) -> CharacterSheet): LevelGain {
    val second = LevelGain.award(sheet(null), false, noDice)
    val atSecond = sheet(second)
    return second.copy(third = ThirdLevelGain.award(atSecond, HeroSubclass.forClass(atSecond.basis), false, noDice))
}

private fun spent(sheet: CharacterSheet): ActorRuntimeState = ActorRuntimeState.fresh(sheet).withClassCounters(sheet).let { fresh ->
    fresh.copy(
        currentHp = fresh.maxHp - 3, maxHp = fresh.maxHp - 1, tempHp = 7,
        availableHitDice = listOf(sheet.hitDie.value),
        slots = fresh.slots.map { it.copy(used = it.maximum) },
        resources = fresh.resources.map { it.copy(left = 0) },
        conditions = setOf(Condition.FRIGHTENED), movementLeft = 5.0,
        point = RuntimePoint(2.0, 3.0, 4.0), lastLongRest = 80,
    )
}

private fun customSheet(basis: ClassBasis, input: CharacterSheetInput, gain: LevelGain?): CharacterSheet =
    input.build(hero(basis), armorTable, gain = gain)

private val armorTable by lazy {
    val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    SqliteCatalogAdapter(path, expectedCatalogHash()).use { HeroArmorTable.load(it) }
}
