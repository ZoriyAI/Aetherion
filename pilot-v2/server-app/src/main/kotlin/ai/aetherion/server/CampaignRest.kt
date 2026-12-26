package ai.aetherion.server

import ai.aetherion.domain.DieSides
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.LongRest
import ai.aetherion.rules.LongRestActivity
import ai.aetherion.rules.LongRestRecovery
import ai.aetherion.rules.RestMinute
import ai.aetherion.rules.RestMinutes
import ai.aetherion.rules.ShortRest

internal enum class RestKind { SHORT, LONG }

internal data class RestOutcome(val actor: ActorRuntimeState, val minute: Long, val face: Int? = null, val healed: Int = 0)

/** Called only after the AI GM and player confirm uninterrupted downtime for this hero.
 * The dispatcher owns the persisted decision window and must close it before another action.
 */
internal object CampaignRest {
    fun begin(sheet: CharacterSheet, actor: ActorRuntimeState, minute: Long, kind: RestKind): RestOutcome {
        RestMinute(minute)
        return when (kind) {
            RestKind.SHORT -> {
                val completed = completedShortRest(sheet, actor)
                val next = CampaignRestRecovery.shortRest(sheet, actor, completed)
                RestOutcome(next, RestMinute(minute).after(RestMinutes(60)).value)
            }
            RestKind.LONG -> longRest(sheet, actor, minute)
        }
    }

    /** One explicit decision, one die. The campaign clock has already advanced in begin. */
    fun spend(sheet: CharacterSheet, actor: ActorRuntimeState, minute: Long, dice: DicePort): RestOutcome {
        RestMinute(minute)
        val rest = completedShortRest(sheet, actor)
        val die = requireNotNull(rest.available.firstOrNull())
        val step = rest.spend(sheet.hero, die, dice)
        val next = actor.copy(
            currentHp = step.remaining.hp.value,
            availableHitDice = step.remaining.available.map { it.value },
        )
        return RestOutcome(next, minute, step.spend.face, step.spend.recovered.value)
    }

    private fun completedShortRest(sheet: CharacterSheet, actor: ActorRuntimeState): ShortRest {
        val unit = actor.toCombatant(sheet)
        require(!unit.death.dead)
        CampaignRestRecovery.profile(sheet, actor)
        return ShortRest.complete(
            sheet.hero,
            unit.actor.hp,
            unit.actor.maxHp,
            sheet.scores.constitution,
            actor.availableHitDice.map(::DieSides),
            60,
            emptySet(),
        )
    }

    private fun longRest(sheet: CharacterSheet, actor: ActorRuntimeState, minute: Long): RestOutcome {
        val started = LongRest.start(
            actor.toCombatant(sheet),
            CampaignRestRecovery.profile(sheet, actor),
            RestMinute(minute),
            actor.lastLongRest?.let(::RestMinute),
        )
        val slept = started.advance(sheet.hero, LongRestActivity.SLEEP, RestMinutes(480))
        val result = slept.finish(sheet.hero, slept.progress.now, LongRestRecovery(emptySet()))
        val next = actor.update(result.combatant).copy(
            availableHitDice = result.availableHitDice.map { it.value },
            lastLongRest = result.completedAtMinute.value,
        )
        return RestOutcome(next, result.completedAtMinute.value, healed = result.combatant.actor.hp.value - actor.currentHp)
    }
}
