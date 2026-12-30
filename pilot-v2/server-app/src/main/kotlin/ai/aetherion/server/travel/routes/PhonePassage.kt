package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId

/** Names and private observations are operator data. Only the current seat's note may leave the server. */
@JvmRecord
internal data class PhoneSeat(val actor: String, val whisper: String) {
    init {
        ActorId(actor)
        require(whisper.length <= 96 && whisper.none { it.isISOControl() })
    }
}

@JvmRecord
internal data class PhoneTable(val id: String, val seats: List<PhoneSeat>, val passage: RouteRecord) {
    init {
        CampaignId(id)
        val players = seats.map { it.actor }.toSet()
        require(seats.size in 1..4 && players.size == seats.size)
        require(passage.roster.map { it.key }.containsAll(players))
        require(passage.route.all { leg -> leg.attacks.all { it.owner in players } })
        val mover = passage.roster.single { it.key == passage.mover }
        require(mover.key in players || mover.concentration == null)
    }

    fun seat(actor: String): Int = seats.indexOfFirst { it.actor == actor } + 1
}

internal enum class PhonePhase { OPPORTUNITY, SAVE, MOVED, STOPPED }

/** Explicit projection. A public handoff never contains an actor ID, option, HP or private text. */
@JvmRecord
internal data class Handoff(val revision: Long, val seat: Int)

@JvmRecord
internal data class PersonalTurn(
    val revision: Long,
    val seat: Int,
    val phase: PhonePhase,
    val message: String,
    val remaining: Double?,
    val hp: Int?,
    val targetSeat: Int?,
)

internal class PhonePassage(private val trial: RouteTrial, private val table: PhoneTable) {
    private val id = CampaignId(table.id)

    fun resume(): Handoff = handoff(trial.read(id))

    private fun handoff(state: RouteReadback): Handoff {
        val recipient = state.progress.waitingFor?.raw ?: table.passage.mover
        return Handoff(state.revision, table.seat(recipient))
    }

    fun reveal(expected: Long): PersonalTurn {
        val state = trial.read(id)
        require(state.revision == expected)
        val recipient = handoff(state).seat
        val progress = state.progress
        val phase = when {
            progress.state.window != null -> PhonePhase.OPPORTUNITY
            progress.state.awaitingConcentration != null -> PhonePhase.SAVE
            progress.stopped -> PhonePhase.STOPPED
            else -> PhonePhase.MOVED
        }
        val note = table.seats.getOrNull(recipient - 1)?.whisper.orEmpty()
        val owner = progress.state.fighters.getValue(progress.order.mover)
        val ownResult = recipient != 0 && progress.waitingFor == null
        val target = if (phase == PhonePhase.OPPORTUNITY) table.seat(table.passage.mover) else null
        return PersonalTurn(
            expected,
            recipient,
            phase,
            note,
            owner.movementLeft.takeIf { ownResult },
            owner.actor.hp.value.takeIf { ownResult },
            target,
        )
    }

    fun answer(expected: Long, choice: RouteChoice): Handoff {
        val state = trial.read(id)
        require(state.revision == expected)
        val actor = requireNotNull(state.progress.waitingFor)
        require(table.seat(actor.raw) > 0)
        require((choice == RouteChoice.CONCENTRATION_SAVE) == (state.progress.state.awaitingConcentration != null))
        return handoff(trial.decide(id, expected, actor, choice))
    }
}
