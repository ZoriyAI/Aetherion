package ai.aetherion.rules

import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent

/** Resolved by the trusted content adapter, never supplied in a free-text recipe. */
fun interface ReviewedBlueprints {
    fun find(key: BlueprintId): Blueprint?
}

internal class WorldEffects(private val catalog: CatalogRepository, private val blueprints: ReviewedBlueprints) {
    fun apply(state: CombatState, trigger: Trigger, op: Effect.World): CombatState = when (op) {
        is Effect.SpawnEntityFromBlueprint -> {
            val entry = requireNotNull(catalog.findRecord(op.blueprint))
            require(entry.admission == CatalogAdmission.ACCEPTED)
            val blueprint = requireNotNull(blueprints.find(entry.id))
            require(blueprint.id == entry.id)
            val result = TableEngine().spawn(state.campaign(), blueprint, op.instance)
            require(result is CommandResult.Accepted)
            state.copy(entities = result.state.entities)
        }
        is Effect.TransformEntity -> transform(state, trigger, op)
        is Effect.RevealObserverKnowledge -> {
            require(state.entities.any { it.id == op.instance })
            state.copy(revealed = state.revealed + (trigger.target to op.instance))
        }
        is Effect.MutateMagicState -> suppress(state, op)
        is Effect.AttachTemporaryComponent -> {
            require(op.expiresAtRound > 0 && state.entities.any { it.id == op.entity })
            state.copy(temporary = state.temporary + TemporaryPart(op.entity, op.light, op.expiresAtRound))
        }
    }

    private fun transform(state: CombatState, trigger: Trigger, op: Effect.TransformEntity): CombatState {
        val form = op.form?.let {
            val entry = requireNotNull(catalog.findRecord(it))
            require(entry.admission == CatalogAdmission.ACCEPTED && entry.domain == CatalogDomain.MONSTER)
            requireNotNull(entry.facts.monster)
        }
        return state.replace(state.fighters.getValue(trigger.target).copy(form = form))
    }

    private fun suppress(state: CombatState, op: Effect.MutateMagicState): CombatState {
        val item = requireNotNull(state.entities.singleOrNull { it.id == op.instance })
        val magic = requireNotNull(item.get<MagicStateComponent>())
        require(magic.nature == MagicNature.CONFIRMED_YES)
        val next = item.withComponent(magic.copy(suppressed = op.suppress))
        return state.copy(entities = state.entities.map { if (it.id == next.id) next else it })
    }
}
