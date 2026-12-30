package ai.aetherion.rules

/** Coordinates class recovery with the same [CombatantHealth] authority used by combat and short-rest healing. */
internal object LongRestBenefits {
    /** Rest eligibility is supplied by [LongRest]; vitality resolves first, then slots and eligible resources recover. */
    fun apply(unit: Combatant, profile: LongRestProfile, recovery: LongRestRecovery): Combatant {
        require(!unit.death.dead)
        val candidate = unit.instancesOf(Condition.EXHAUSTION)
            .filter { it in recovery.eligibleExhaustion }.maxByOrNull { it.version }
        val rested = candidate?.let { unit.endInstance(Effect.RemoveCondition(Condition.EXHAUSTION, it)) } ?: unit
        val recovered = rested.changeHealth(HealthChange.Rest(profile.normalMaximumHp))
        val actor = SpellSlotPool(recovered.actor).restoreAll()
        val resources = rested.resources.mapValues { (resource, counter) ->
            when (resource.pool) {
                Pool.FOCUS, Pool.RAGE, Pool.CHANNEL_DIVINITY, Pool.SECOND_WIND, Pool.ACTION_SURGE, Pool.LAY_ON_HANDS,
                Pool.BARDIC_INSPIRATION, Pool.ARCANE_RECOVERY,
                ->
                    counter.copy(left = counter.maximum)
                Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION -> counter
                Pool.SPELL_SLOT -> error("Spell slots belong to ActorState")
            }
        }
        return recovered.copy(
            actor = actor,
            resources = resources,
            rage = null,
            creature = rested.creature?.afterCompletedRest()?.copy(resistanceSpent = 0),
        )
    }

    /**
     * Restores shared pools and pact slots, then delegates Bard recovery to [BardicInspiration.afterShortRest].
     * [ShortRest.recoverFeatures] and interrupted [LongRest] use the same profile-supplied eligibility;
     * absent Bard authority preserves the counter without inferring a class or level from stored resources.
     */
    fun shortRest(unit: Combatant, profile: LongRestProfile): Combatant {
        val resources = unit.resources.mapValues { (resource, counter) ->
            when (resource.pool) {
                Pool.FOCUS, Pool.ACTION_SURGE -> counter.copy(left = counter.maximum)
                Pool.RAGE, Pool.CHANNEL_DIVINITY, Pool.SECOND_WIND ->
                    counter.copy(left = minOf(counter.maximum.toLong(), counter.left.toLong() + 1).toInt())
                Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION, Pool.LAY_ON_HANDS, Pool.BARDIC_INSPIRATION, Pool.ARCANE_RECOVERY -> counter
                Pool.SPELL_SLOT -> error("Spell slots belong to ActorState")
            }
        }
        val actor = SpellSlotPool(unit.actor).restoreUpTo(profile.shortRestSlotRecovery)
        val rested = unit.copy(actor = actor, resources = resources, creature = unit.creature?.afterCompletedRest(), rage = null)
        return profile.bardicInspiration?.afterShortRest(rested) ?: rested
    }

    fun sleep(unit: Combatant): Pair<Combatant, ConditionInstance> {
        val version = Math.incrementExact(unit.conditionInstances.maxOfOrNull { it.version } ?: 0L)
        val condition = ConditionInstance(Condition.UNCONSCIOUS, unit.actor.id, version)
        return unit.applyInstance(condition) to condition
    }

    fun wake(unit: Combatant, condition: ConditionInstance?): Combatant =
        if (condition == null) unit else unit.endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, condition))
}
