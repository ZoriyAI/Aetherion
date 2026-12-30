package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Pool

internal object RuntimeStateMapping {
    fun fresh(sheet: CharacterSheet) = ActorRuntimeState(
        sheet.hero.raw, sheet.armorClass.value, sheet.maximumHp.value, sheet.maximumHp.value, 0,
        RuntimeDeath(0, 0, false, false), emptySet(), emptyList(), false,
        CharacterLevelSlots.forSheet(sheet), null,
        listOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION).map { RuntimePool(it, 1, 1) },
        RuntimePoint(0.0, 0.0, 0.0), 0.0, List(sheet.level.value) { sheet.hitDie.value }, null,
    )

    fun toCombatant(state: ActorRuntimeState, sheet: CharacterSheet): Combatant = with(state) {
        require(hero == sheet.hero.raw && armorClass == sheet.armorClass.value)
        require(maxHp <= sheet.maximumHp.value)
        validateClassCounters(this, sheet)
        require(availableHitDice.size <= sheet.level.value && availableHitDice.all { it == sheet.hitDie.value })
        require(slots.map { it.copy(used = 0) } == CharacterLevelSlots.forSheet(sheet))
        CombatantFactory.assemble(
            ActorStateCodec.restore(
                ActorId(hero),
                HitPoints(currentHp),
                HitPoints(maxHp),
                HitPoints(tempHp),
                listOfNotNull(concentration?.let(::SpellId)),
                slots.map { it.slot() },
            ),
            sheet.armorClass, point.point(), movementLeft, death.track(), conditions,
            resources.associate { it.resource() to it.counter() },
            conditionInstances = conditionInstances.map { it.instance() }.toSet(), unconsciousFromHp = unconsciousFromHp,
            dangerSense = sheet.basis == ClassBasis.BARBARIAN && sheet.level.value >= 2,
            rage = rageClock?.effect(),
            champion = sheet.champion,
            firstHitRider = sheet.firstHitRider,
        )
    }

    private fun validateClassCounters(state: ActorRuntimeState, sheet: CharacterSheet) {
        validateSpellcasterCounters(state, sheet)
        validateWarriorCounters(state, sheet)
        validateRageCounter(state, sheet)
        validatePointCounters(state, sheet)
    }

    private fun validateSpellcasterCounters(state: ActorRuntimeState, sheet: CharacterSheet) = with(state) {
        resources.singleOrNull { it.pool == Pool.ARCANE_RECOVERY }?.let {
            require(sheet.basis == ClassBasis.WIZARD && it.maximum == 1)
        }
        resources.singleOrNull { it.pool == Pool.BARDIC_INSPIRATION }?.let { require(it.maximum == sheet.bardic?.maximum) }
    }

    private fun validateWarriorCounters(state: ActorRuntimeState, sheet: CharacterSheet) = with(state) {
        resources.singleOrNull { it.pool == Pool.SECOND_WIND }?.let { require(it.maximum == sheet.wind?.maximum) }
        resources.singleOrNull { it.pool == Pool.ACTION_SURGE }?.let { require(it.maximum == sheet.surge?.maximum) }
    }

    private fun validateRageCounter(state: ActorRuntimeState, sheet: CharacterSheet) = with(state) {
        val rage = resources.singleOrNull { it.pool == Pool.RAGE }
        if (rage != null) require(rage.maximum == sheet.rageFeature?.maximum)
        if (rageClock != null) require(rage != null && rage.left < rage.maximum && !sheet.heavyArmor)
    }

    private fun validatePointCounters(state: ActorRuntimeState, sheet: CharacterSheet) = with(state) {
        resources.singleOrNull { it.pool == Pool.LAY_ON_HANDS }?.let { require(it.maximum == sheet.hands?.maximum) }
        resources.singleOrNull { it.pool == Pool.FOCUS }?.let { require(it.maximum == sheet.focusLimit) }
    }

    fun update(state: ActorRuntimeState, unit: Combatant, ownTurn: Int?): ActorRuntimeState = with(state) {
        require(unit.actor.id.raw == hero && unit.ac.value == armorClass)
        require(unit.modifiers.isEmpty() && unit.form == null && unit.creature == null)
        require(unit.actor.activeConcentrations.size <= 1)
        require(resources.none { it.pool in classPools && it.resource() !in unit.resources })
        require(unit.actor.slots.map { it.circle.value }.toSet() == slots.map { it.circle }.toSet())
        copy(
            currentHp = unit.actor.hp.value, maxHp = unit.actor.maxHp.value, tempHp = unit.actor.tempHp.value,
            death = RuntimeDeath(unit.death.successes, unit.death.failures, unit.death.stable, unit.death.dead),
            conditions = unit.conditions.toSet(),
            conditionInstances = unit.recordedConditionInstances().map {
                RuntimeCondition(it.condition, it.source?.raw, it.version, it.grappleRange?.value)
            },
            unconsciousFromHp = unit.isUnconsciousFromHp(),
            slots = unit.actor.slots.map { slot ->
                val prior = slots.single { it.circle == slot.circle.value }
                require(slot.max.value == prior.maximum)
                prior.copy(used = slot.used.value)
            },
            concentration = unit.actor.activeConcentrations.singleOrNull()?.raw,
            rageClock = unit.rage?.let {
                RuntimeRage(it.startedOn.value, requireNotNull(ownTurn ?: rageClock?.current), it.expiresAfter.value)
            },
            resources = unit.resources.map { (key, counter) -> RuntimePool(key.pool, counter.left, counter.maximum) },
            point = RuntimePoint(unit.point.x, unit.point.y, unit.point.z), movementLeft = unit.movementLeft,
        )
    }

    private val classPools = setOf(
        Pool.SECOND_WIND,
        Pool.ACTION_SURGE,
        Pool.RAGE,
        Pool.LAY_ON_HANDS,
        Pool.FOCUS,
        Pool.BARDIC_INSPIRATION,
        Pool.ARCANE_RECOVERY,
    )
}
