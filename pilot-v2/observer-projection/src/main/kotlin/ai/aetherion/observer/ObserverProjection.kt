package ai.aetherion.observer

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.RollKind

/** The single disclosure boundary: build a fresh view for each authenticated actor. */
class ObserverProjection {
    fun project(input: ProjectionInput, observer: ActorId): ObserverView = ObserverView(
        actorId = observer,
        stateVersion = input.stateVersion,
        entities = input.entities.filter { observer in it.visibleTo }.map { projectEntity(it, observer) },
        rolls = input.rolls.filter { canSeeRoll(it, observer) }.map { projectRoll(it, observer) },
    )

    private fun projectEntity(input: ProjectionEntity, observer: ActorId): ObserverEntityView {
        val knowledge = input.knowledge[observer] ?: EntityKnowledge()
        val appearance = when (knowledge.identity) {
            IdentityKnowledge.UNIDENTIFIED -> input.publicAppearanceKey
            IdentityKnowledge.IDENTIFIED -> input.identifiedAppearanceKey
        }
        val light = input.entity.get<LightEmitterComponent>()
        val own = input.owner == observer
        return ObserverEntityView(
            publicRef = input.publicRef,
            appearanceKey = appearance,
            personalAlias = knowledge.personalAlias,
            identity = knowledge.identity,
            magicDetection = knowledge.magicDetection,
            hp = input.hp.takeIf { own },
            maxHp = input.maxHp.takeIf { own },
            armorClass = input.armorClass.takeIf { own },
            visibleLightBrightFt = light?.brightFt,
            visibleLightDimFt = light?.dimFt,
        )
    }

    private fun canSeeRoll(roll: ProjectionRoll, observer: ActorId): Boolean =
        roll.actorId == observer || roll.public || observer in roll.visibleTo

    private fun projectRoll(roll: ProjectionRoll, observer: ActorId): ObserverRollView {
        val publicRule = roll.kind == RollKind.DEATH_SAVE || roll.kind == RollKind.MALNUTRITION_SAVE
        val visibility = when {
            publicRule || roll.dcPublic -> DcVisibility.PUBLIC
            observer in roll.dcVisibleTo -> DcVisibility.PRIVATE
            else -> DcVisibility.HIDDEN
        }
        val dc = when {
            publicRule -> DifficultyClass(10)
            visibility != DcVisibility.HIDDEN -> roll.dc
            else -> null
        }
        return ObserverRollView(roll.actorId, roll.kind, dc, visibility, roll.total)
    }
}
