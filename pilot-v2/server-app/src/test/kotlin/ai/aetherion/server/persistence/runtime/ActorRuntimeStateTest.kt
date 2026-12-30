package ai.aetherion.server

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.FirstHitRider
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ActorRuntimeStateTest {
    @Test
    fun freshResourcesUse2024LevelOneSlotsIncludingHalfCastersAndPactMagic() {
        val expected = mapOf(
            ClassBasis.BARD to 2,
            ClassBasis.CLERIC to 2,
            ClassBasis.DRUID to 2,
            ClassBasis.PALADIN to 2,
            ClassBasis.RANGER to 2,
            ClassBasis.SORCERER to 2,
            ClassBasis.WARLOCK to 1,
            ClassBasis.WIZARD to 2,
        )
        ClassBasis.entries.forEach { basis ->
            val sheet = characterInput(basis).build(hero(basis))
            val state = ActorRuntimeState.fresh(sheet)
            assertEquals(sheet.maximumHp.value, state.currentHp)
            assertEquals(listOf(sheet.hitDie.value), state.availableHitDice)
            assertEquals(0.0, state.movementLeft)
            assertEquals(listOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION), state.resources.map { it.pool })
            assertTrue(state.resources.all { it.left == 1 && it.maximum == 1 })
            assertEquals(expected[basis] ?: 0, state.slots.sumOf { it.maximum })
            assertEquals(if (basis == ClassBasis.WARLOCK) 1 else 0, state.slots.sumOf { it.shortRestRecovery })
            assertEquals(state, reopen(state))
            assertEquals(state, state.update(state.toCombatant(sheet)))
        }
    }

    @Test
    fun combatUpdatesKeepSpentRestResourcesAndPositionAcrossStrictJson() {
        val sheet = characterInput(ClassBasis.WARLOCK).build(hero(ClassBasis.WARLOCK))
        val base = ActorRuntimeState.fresh(sheet).copy(availableHitDice = emptyList(), lastLongRest = 100L)
        val unit = base.toCombatant(sheet)
        val actor = ActorStateCodec.restore(
            unit.actor.id,
            HitPoints(3),
            HitPoints(8),
            HitPoints(4),
            listOf(SpellId("hex")),
            unit.actor.slots.map { it.copy(used = ai.aetherion.domain.SlotCount(1)) },
        )
        val changed = unit.tweaked(
            actor = actor,
            point = Point3(15.0, 5.0, 2.0),
            movementLeft = 10.0,
            resources = unit.resources + (Resource(Pool.REACTION) to Counter(0, 1)),
        )
        val saved = reopen(base.update(changed))
        assertEquals(changed, saved.toCombatant(sheet))
        assertEquals(emptyList<Int>(), saved.availableHitDice)
        assertEquals(100L, saved.lastLongRest)
        assertEquals(1, saved.slots.single().shortRestRecovery)
    }

    @Test
    fun updateRejectsUnrepresentedChangesRatherThanDroppingThem() {
        val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        val state = ActorRuntimeState.fresh(sheet)
        val unit = state.toCombatant(sheet)
        assertThrows(IllegalArgumentException::class.java) {
            state.update(unit.withSituationalModifiers(values = mapOf(ModifierId("bless") to Modifier.Advantage)))
        }
        assertThrows(IllegalArgumentException::class.java) {
            state.update(unit.tweaked(ac = ai.aetherion.domain.ArmorClass(unit.ac.value + 1)))
        }
        assertThrows(IllegalArgumentException::class.java) {
            state.update(unit.tweaked(actor = ActorStateCodec.restore(ai.aetherion.domain.ActorId("other"), HitPoints(1), HitPoints(1))))
        }
    }

    @Test
    fun firstHitRiderIsRestoredOnlyFromEarnedSubclassAndNeverStoredInRuntime() {
        val basis = ClassBasis.BARBARIAN
        val growth = LevelGain(null, LevelGain.fixedGain(growthSheet(basis)))
        val levelTwo = growthSheet(basis, growth)
        val third = ThirdLevelGain(null, LevelGain.fixedGain(levelTwo), HeroSubclass.BERSERKER)
        val levelThree = growthSheet(basis, growth.copy(third = third))
        assertNull(reopen(ActorRuntimeState.fresh(levelTwo)).toCombatant(levelTwo).firstHitRider)
        val state = ActorRuntimeState.fresh(levelThree)
        val saved = reopen(state.update(state.toCombatant(levelThree)))
        assertFalse(trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(saved).has("firstHitRider"))
        assertEquals(FirstHitRider.RAGE_DICE, saved.toCombatant(levelThree).firstHitRider)
    }

    @Test
    fun combatantPersistenceCoverageMustBeRevisitedForEveryNewStoredField() {
        val fields = ai.aetherion.rules.Combatant::class.java.declaredFields
            .filterNot { java.lang.reflect.Modifier.isStatic(it.modifiers) }.map { it.name }.toSet()
        assertEquals(
            setOf(
                "actor", "ac", "point", "movementLeft", "death", "conditions", "resources", "modifiers",
                "form", "creature", "conditionInstances", "unconsciousFromHp", "dangerSense", "rage", "champion",
                "firstHitRider",
            ),
            fields,
        )
    }

    @Test
    fun ownViewDisclosesResourceValuesWithoutConditionSources() {
        val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        val state = ActorRuntimeState.fresh(sheet).copy(
            conditions = setOf(Condition.CHARMED),
            conditionInstances = listOf(RuntimeCondition(Condition.CHARMED, "hidden-caster", 4L, null)),
        )
        val view = state.view()
        assertEquals(
            setOf(
                "currentHp", "maxHp", "tempHp", "death", "conditions", "exhaustion", "slots", "concentration",
                "resources", "point", "movementLeft", "availableHitDice", "lastLongRest",
            ),
            view.keys,
        )
        val text = trialJson.writeValueAsString(view)
        assertFalse(text.contains("hidden-caster"))
        assertFalse(text.contains("conditionInstances"))
        assertFalse(text.contains("hero"))
    }
}

internal fun reopen(state: ActorRuntimeState): ActorRuntimeState =
    trialJson.readValue(trialJson.writeValueAsString(state), ActorRuntimeState::class.java)
