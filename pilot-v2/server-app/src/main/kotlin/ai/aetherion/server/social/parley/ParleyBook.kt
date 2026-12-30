package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Reception

@JvmRecord
internal data class ParleyOffer(
    val line: HeroLine,
    val recipient: ResidentKey,
    val ceasefire: Boolean,
    val waiting: List<String> = emptyList(),
) {
    fun key() = (if (ceasefire) "PEACE:" else "PARLEY:") + recipient.instance

    fun validate(game: CampaignSessionV2, engine: CampaignBattle) {
        require(line.kind == MoveKind.FREE && game.activity == null && game.base.pending == null && game.base.plan == null)
        require(game.base.active == (waiting.firstOrNull() ?: line.seat))
        val group = game.groupEncounter(engine)
        if (waiting.isNotEmpty()) {
            validateVote(game, requireNotNull(group))
        } else {
            val duel = game.encounter(engine)
            require(group?.outcome == null && duel?.ended != true)
            val frame = requireNotNull(group?.frame ?: duel?.frame)
            require(key() in game.influenceTargets(frame, line, duel?.journal?.opponent))
        }
    }

    private fun validateVote(game: CampaignSessionV2, check: PartyResult) {
        require(ceasefire && check.frame.next.raw == line.seat && check.outcome == null)
        require(check.canRatify() && waiting == check.voters().takeLast(waiting.size))
        require(game.base.story.history.last().hero == line)
        val terms = requireNotNull(check.journal.decisions.last().influence)
        require(terms.ceasefire && terms.recipient == recipient)
    }
}

internal fun PartyResult.voters() = actors.filterValues { it.currentHp > 0 }.keys.filter { it != frame.next.raw }

internal fun PartyResult.canRatify() = frame.readyForPeace(actors.keys.map(::ActorId).toSet())

@JvmRecord
internal data class ParleyAttempt(
    val operation: String,
    val revision: Long,
    val minute: Long,
    val position: Int,
    val place: String,
    val terms: InfluenceTerms,
    val agreed: Boolean,
    val total: Int?,
)

@JvmRecord
internal data class ParleyBook(val pending: ParleyOffer?, val attempts: List<ParleyAttempt>) {
    fun validate(game: CampaignSessionV2, engine: CampaignBattle) {
        pending?.validate(game, engine)
        require(attempts.zipWithNext().all { (a, b) -> a.revision < b.revision && a.position < b.position && a.minute <= b.minute })
        attempts.forEach {
            require(it.revision in 1..game.base.revision && game.base.receipts[it.revision.toInt() - 1] == it.operation)
            require(it.minute in 0..game.minute && it.position in game.base.story.history.indices)
            require(it.terms.recipient in game.district(it.place).people.keys())
            require(game.base.story.history[it.position].hero.kind == MoveKind.FREE)
            if (it.terms.reception != Reception.HESITANT) {
                require(it.total == null && it.agreed == (it.terms.reception == Reception.WILLING))
            }
        }
    }

    fun failed(game: CampaignSessionV2, offer: ParleyOffer) = attempts.filter {
        it.place == game.here() &&
            it.terms.recipient == offer.recipient &&
            game.minute - it.minute < 1440 &&
            it.terms.reception == Reception.HESITANT &&
            !it.agreed &&
            game.base.story.history[it.position].hero.seat == offer.line.seat
    }.map { mapOf("words" to game.base.story.history[it.position].hero.words, "skill" to it.terms.skill.name) }
}

internal fun CampaignSessionV2.proposeParley(key: String, line: HeroLine): CampaignSessionV2 {
    val recipient = residents.keys().single { it.instance == key.substringAfter(':') }
    val offer = ParleyOffer(line, recipient, key.startsWith("PEACE:"))
    return copy(base = base.copy(answer = null, lastRoll = null), parleys = ParleyBook(offer, parleys?.attempts.orEmpty()))
}

internal fun CampaignSessionV2.parleyView(): Map<String, Any> {
    val offer = parleys?.pending ?: return emptyMap()
    val fields = mapOf(
        "kind" to if (offer.waiting.isEmpty()) "INFLUENCE" else "TRUCE_VOTE",
        "person" to residents.person(offer.recipient, base.story.world),
        "words" to offer.line.words,
        "ceasefire" to offer.ceasefire,
    )
    return mapOf("parley" to fields)
}
