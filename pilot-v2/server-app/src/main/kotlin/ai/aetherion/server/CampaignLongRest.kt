package ai.aetherion.server

import ai.aetherion.domain.DieSides
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.LongRest
import ai.aetherion.rules.LongRestActivity
import ai.aetherion.rules.LongRestInterruption
import ai.aetherion.rules.LongRestPhase
import ai.aetherion.rules.LongRestRecovery
import ai.aetherion.rules.RestMinute
import ai.aetherion.rules.RestMinutes

internal enum class LongRestStepKind { SLEEP, LIGHT_ACTIVITY, SLEEP_UNTIL_COMPLETE, INTERRUPT, RESUME, SPEND }

/** Only server-owned, verified interruption events may enter the journal. */
@JvmRecord
internal data class LongRestStep(val kind: LongRestStepKind, val value: Long, val cause: LongRestInterruption?, val face: Int?) {
    init {
        when (kind) {
            LongRestStepKind.SLEEP, LongRestStepKind.LIGHT_ACTIVITY -> require(value == 60L && cause == null && face == null)
            LongRestStepKind.SLEEP_UNTIL_COMPLETE -> require(value > 0 && cause == null && face == null)
            LongRestStepKind.INTERRUPT -> require(value >= 0 && cause != null && face == null)
            LongRestStepKind.RESUME -> require(value >= 0 && cause == null && face == null)
            LongRestStepKind.SPEND -> require(value in setOf(6L, 8L, 10L, 12L) && cause == null && face != null && face in 1..value)
        }
    }
}

/** Replay retains the initial actor and die faces, so reopening never rolls or recovers again. */
@JvmRecord
internal data class LongRestWindow(val started: Long, val initial: ActorRuntimeState, val steps: List<LongRestStep>) {
    init {
        require(started >= 0)
    }

    fun replay(sheet: CharacterSheet): LongRest {
        val owner = sheet.hero
        var rest = LongRest.start(
            initial.toCombatant(sheet),
            CampaignRestRecovery.profile(sheet, initial),
            RestMinute(started),
            initial.lastLongRest?.let(::RestMinute),
        )
        for (step in steps) {
            rest = when (step.kind) {
                LongRestStepKind.SLEEP -> rest.advance(owner, LongRestActivity.SLEEP, RestMinutes(step.value.toInt()))
                LongRestStepKind.LIGHT_ACTIVITY -> rest.advance(owner, LongRestActivity.LIGHT_ACTIVITY, RestMinutes(step.value.toInt()))
                LongRestStepKind.SLEEP_UNTIL_COMPLETE -> {
                    require(step.value == rest.remainingSleepMinutes())
                    rest.advance(owner, LongRestActivity.SLEEP, RestMinutes(Math.toIntExact(step.value)))
                }
                LongRestStepKind.INTERRUPT -> rest.interrupt(owner, requireNotNull(step.cause), RestMinute(step.value))
                LongRestStepKind.RESUME -> rest.resume(owner, RestMinute(step.value))
                LongRestStepKind.SPEND -> rest.spend(
                    owner,
                    DieSides(step.value.toInt()),
                    DicePort { die ->
                        require(die.value == step.value.toInt())
                        requireNotNull(step.face)
                    },
                ).rest
            }
        }
        return rest
    }

    fun actor(sheet: CharacterSheet, rest: LongRest): ActorRuntimeState =
        initial.update(rest.combatant).copy(availableHitDice = rest.availableHitDice.map { it.value })

    fun append(step: LongRestStep) = copy(steps = steps + step)
}

internal fun CampaignSessionV2.startLongRest(line: HeroLine, engine: CampaignBattle): CampaignSessionV2 {
    val initial = actor().copy(rageClock = null)
    val window = LongRestWindow(minute, initial, emptyList())
    window.replay(sheet(engine.armorTable))
    return copy(
        base = record(line, "Начался долгий отдых.", "Герой устраивается на отдых."),
        actors = actors + (base.active to initial),
        activity = null,
        rest = RestWindow(null, 0, window),
    )
}

internal fun CampaignSessionV2.longRestView(engine: CampaignBattle, window: LongRestWindow): Map<String, Any?> {
    val progress = window.replay(sheet(engine.armorTable)).progress
    val lastInterrupt = if (progress.phase == LongRestPhase.INTERRUPTED) {
        window.steps.lastOrNull { it.kind == LongRestStepKind.INTERRUPT }?.cause
    } else {
        null
    }
    val replay = window.replay(sheet(engine.armorTable))
    return mapOf(
        "kind" to "LONG", "phase" to progress.phase.name, "rested" to progress.rested,
        "asleep" to progress.asleep, "light" to progress.light, "required" to progress.requiredMinutes,
        "interruptions" to progress.interruptions, "canFinish" to progress.canFinish,
        "cause" to lastInterrupt?.name,
        "canSpend" to (replay.shortRest?.available?.isNotEmpty() == true),
    )
}

internal fun CampaignSessionV2.longRestCommand(cmd: CampaignCommand, engine: CampaignBattle, dice: DicePort): CampaignSessionV2 =
    when (cmd.verb) {
        CampaignVerb.REST_STOP -> stopLongRest(cmd, engine)
        CampaignVerb.REST_FINISH -> finishLongRest(cmd, engine)
        else -> advanceLongRest(cmd, engine, dice)
    }

private fun CampaignSessionV2.stopLongRest(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    val window = requireNotNull(rest?.long)
    val sheet = sheet(engine.armorTable)
    val current = window.replay(sheet)
    require(current.progress.now.value == minute && window.actor(sheet, current) == actor())
    val owner = sheet.hero
    cmd.fields()
    val awake = window.initial.update(current.abandon(owner))
        .copy(availableHitDice = current.availableHitDice.map { it.value })
    return copy(
        actors = actors + (cmd.seat to awake),
        rest = null,
        base = base.copy(answer = Narration(NarrationKind.SCENE, "Отдых прекращён.", "Герой возвращается к делам.")),
    )
}

private fun CampaignSessionV2.finishLongRest(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    val window = requireNotNull(rest?.long)
    val sheet = sheet(engine.armorTable)
    val current = window.replay(sheet)
    require(current.progress.now.value == minute && window.actor(sheet, current) == actor())
    cmd.fields()
    // No food or water recovery provenance is currently recorded in campaign state.
    val result = current.finish(sheet.hero, RestMinute(minute), LongRestRecovery(emptySet()))
    val recovered = window.initial.update(result.combatant).copy(
        availableHitDice = result.availableHitDice.map { it.value },
        lastLongRest = result.completedAtMinute.value,
    )
    return copy(
        actors = actors + (cmd.seat to recovered),
        rest = null,
        base = base.copy(answer = Narration(NarrationKind.SCENE, "Долгий отдых завершён.", "Герой готов продолжать.")),
    )
}

private fun CampaignSessionV2.advanceLongRest(cmd: CampaignCommand, engine: CampaignBattle, dice: DicePort): CampaignSessionV2 {
    val window = requireNotNull(rest?.long)
    val sheet = sheet(engine.armorTable)
    val current = window.replay(sheet)
    require(current.progress.now.value == minute && window.actor(sheet, current) == actor())
    val step = campaignLongRestStep(cmd, current, minute, dice)
    return applyLongRestWindow(window.append(step), engine)
}

private fun campaignLongRestStep(cmd: CampaignCommand, current: LongRest, minute: Long, dice: DicePort): LongRestStep = when (cmd.verb) {
    CampaignVerb.REST_STEP -> restProgressStep(cmd, current)
    CampaignVerb.REST_RESUME -> {
        cmd.fields()
        LongRestStep(LongRestStepKind.RESUME, minute, null, null)
    }
    CampaignVerb.REST_SPEND -> {
        cmd.fields()
        require(current.progress.phase == LongRestPhase.INTERRUPTED)
        val die = requireNotNull(current.shortRest?.available?.firstOrNull())
        LongRestStep(LongRestStepKind.SPEND, die.value.toLong(), null, dice.roll(die))
    }
    else -> throw IllegalArgumentException()
}

private fun restProgressStep(cmd: CampaignCommand, current: LongRest): LongRestStep {
    val activity = LongRestActivity.valueOf(cmd.text("activity"))
    if (cmd.input.has("untilComplete")) {
        cmd.fields("activity", "untilComplete")
        require(
            activity == LongRestActivity.SLEEP &&
                cmd.input.path("untilComplete").isBoolean &&
                cmd.input.path("untilComplete").booleanValue(),
        )
        return LongRestStep(LongRestStepKind.SLEEP_UNTIL_COMPLETE, current.remainingSleepMinutes(), null, null)
    }
    cmd.fields("activity")
    return LongRestStep(LongRestStepKind.valueOf(activity.name), 60, null, null)
}

/** Used by a world-event adapter only after it has verified an actual interruption. */
internal fun CampaignSessionV2.applyLongRestWindow(window: LongRestWindow, engine: CampaignBattle): CampaignSessionV2 {
    val sheet = sheet(engine.armorTable)
    val replay = window.replay(sheet)
    return copy(
        actors = actors + (base.active to window.actor(sheet, replay)),
        minute = replay.progress.now.value,
        rest = RestWindow(null, 0, window),
    )
}

private fun LongRest.remainingSleepMinutes(): Long {
    require(progress.phase == LongRestPhase.RESTING && !progress.canFinish)
    return maxOf(progress.requiredMinutes - progress.rested, 360L - progress.asleep)
}
