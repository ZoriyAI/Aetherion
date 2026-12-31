package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.StableRecovery

/** A completed wait reveals the elapsed time and aggregate result, never another player's timer. */
@JvmRecord
internal data class RecoveryWait(val minutes: Int, val count: Int) {
    init {
        require(minutes in 1..240 && count in 1..4)
    }
}

/** Private absolute deadlines are part of the campaign snapshot and its replayable delta. */
@JvmRecord
internal data class RecoveryClock(val deadlines: Map<String, Long>, val waited: RecoveryWait?) {
    fun validate(state: CampaignSessionV2) {
        require(deadlines.isNotEmpty() || waited != null)
        require(deadlines.keys == state.stableSeats())
        require(deadlines.values.all { it > state.minute && it - state.minute <= 240 })
    }
}

private fun CampaignSessionV2.stableSeats() = actors.filterValues {
    it.currentHp == 0 && it.death.stable && !it.death.dead
}.keys

private fun CampaignSessionV2.canWait(free: Boolean) =
    free && tacticalMind == null && bardicOffer == null && finale == null && stableSeats().isNotEmpty()

internal fun CampaignSessionV2.recoveryView(free: Boolean) = buildMap<String, Any> {
    if (canWait(free)) put("canWaitForRecovery", true)
    recovery?.waited?.let { put("recoveryWait", mapOf("minutes" to it.minutes, "count" to it.count)) }
}

internal fun CampaignSessionV2.requestRecovery(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    cmd.fields()
    require(canWait(freeForDecision(engine)))
    return this
}

/**
 * Run once under the revision lock, before commissions and rage see the elapsed time.
 * An ordinary time advance also pays due recovery. Waiting grants no rest benefits.
 */
internal fun CampaignSessionV2.settleRecovery(verb: CampaignVerb, engine: CampaignBattle, dice: DicePort): CampaignSessionV2 {
    if (verb == CampaignVerb.CONTINUE) return this
    val deadlines = stableSeats().sorted().associateWith { seat ->
        recovery?.deadlines?.get(seat) ?: StableRecovery.schedule(minute, dice)
    }
    if (deadlines.isEmpty()) return copy(recovery = null)
    val waiting = verb == CampaignVerb.WAIT_FOR_RECOVERY
    val now = if (waiting) deadlines.values.min() else minute
    val due = deadlines.filterValues { it <= now }.keys
    val receipt = if (waiting) RecoveryWait(Math.toIntExact(now - minute), due.size) else null
    val remaining = deadlines - due
    val clock = if (remaining.isEmpty() && receipt == null) null else RecoveryClock(remaining, receipt)
    val updated = actors.mapValues { (seat, actor) ->
        if (seat !in due) actor else actor.update(StableRecovery.recover(actor.toCombatant(sheet(engine.armorTable, seat))))
    }
    return copy(minute = now, actors = updated, recovery = clock)
}
