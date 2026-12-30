package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId

/** Entry through the existing --rest command; all inputs are trusted diagnostics. */
internal fun LongRestTrial.executeLong(id: CampaignId, args: Array<String>): LongRestReadback = when (args[4]) {
    "long-start" -> {
        require(args.size == 6)
        start(id, trialInput<LongRestSetup>(args[5]))
    }
    "long-read" -> {
        require(args.size == 5)
        read(id)
    }
    "long-choose" -> {
        require(args.size == 10)
        val order = LongRestOrder(LongRestChoice.valueOf(args[7]), args[8].toLong(), args[9].toBooleanStrict())
        choose(id, args[5].toLong(), ActorId(args[6]), order)
    }
    else -> error("Expected long-start, long-read or long-choose")
}

internal fun LongRestReadback.receipt(): Map<String, Any?> = mapOf(
    "revision" to revision,
    "owner" to rest.owner.raw,
    "phase" to rest.progress.phase,
    "minute" to rest.progress.now.value,
    "rested" to rest.progress.rested,
    "sleep" to rest.progress.asleep,
    "light" to rest.progress.light,
    "interruptions" to rest.progress.interruptions,
    "required" to rest.progress.requiredMinutes,
    "canFinish" to rest.progress.canFinish,
    "shortRest" to (rest.shortRest != null),
    "hp" to rest.combatant.actor.hp.value,
    "maximum" to rest.combatant.actor.maxHp.value,
    "temporary" to rest.combatant.actor.tempHp.value,
    "available" to rest.availableHitDice.map { it.value },
    "conditions" to rest.combatant.conditions,
    "exhaustion" to rest.combatant.exhaustionLevel,
    "slots" to rest.combatant.actor.slots.map { LongRestSlot(it.circle.value, it.used.value, it.max.value, 0) },
    "resources" to rest.combatant.resources.map { (resource, counter) -> LongRestPool(resource.pool, counter.left, counter.maximum) },
    "lastDie" to last?.sides?.value,
    "lastRoll" to last?.face,
    "lastRecovered" to last?.recovered?.value,
)
