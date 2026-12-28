package ai.aetherion.server

internal enum class FinaleStage { CLOSE, CLOSED, REOPEN }

@JvmRecord
internal data class ClosingLine(val seat: String, val text: String) {
    init {
        if (text.isNotEmpty()) {
            require(text == text.trim() && text.none { it == '\u2028' || it == '\u2029' })
            text.publicLine(200)
            require(text.codePoints().noneMatch { Character.getType(it) == Character.SURROGATE.toInt() })
        }
    }
}

/** Votes belong to players including those whose hero can no longer act. */
@JvmRecord
internal data class CampaignFinale(val stage: FinaleStage, val starter: String, val words: List<ClosingLine>, val renewed: List<String>) {
    fun signed() = if (stage == FinaleStage.REOPEN) renewed else words.map { it.seat }

    fun validate(game: CampaignSessionV2, engine: CampaignBattle) {
        val base = game.base
        require(base.phase == CampaignPhase.PLAY || base.phase == CampaignPhase.HANDOFF)
        require(game.finaleReady(engine))
        val order = base.voteOrder(starter)
        val signatures = signed()
        require(signatures == order.take(signatures.size))
        require(stage == FinaleStage.REOPEN || renewed.isEmpty())
        if (stage != FinaleStage.CLOSE) {
            require(words.isNotEmpty() && words.map { it.seat } == base.voteOrder(words.first().seat))
        }
        if (stage == FinaleStage.CLOSED) {
            require(base.phase == CampaignPhase.PLAY)
        } else {
            require(order.getOrNull(signatures.size) == base.active)
            require((base.phase == CampaignPhase.PLAY) || signatures.isNotEmpty())
        }
    }

    fun decide(game: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        val decision = cmd.text("decision")
        if (stage == FinaleStage.CLOSED) {
            cmd.fields("decision")
            require(decision == "REOPEN")
            return game.copy(finale = copy(stage = FinaleStage.REOPEN, starter = cmd.seat))
        }
        if (decision == "DECLINE") {
            cmd.fields("decision")
            val closed = if (stage == FinaleStage.REOPEN) {
                copy(stage = FinaleStage.CLOSED, starter = words.first().seat, renewed = emptyList())
            } else {
                null
            }
            return game.copy(finale = closed)
        }
        require(decision == "SIGN")
        cmd.fields("decision", "words")
        return sign(game, cmd.text("words"))
    }

    private fun sign(game: CampaignSessionV2, text: String): CampaignSessionV2 {
        val base = game.base
        val updated = if (stage == FinaleStage.CLOSE) {
            copy(words = words + ClosingLine(base.active, text))
        } else {
            require(text.isEmpty())
            copy(renewed = renewed + base.active)
        }
        val next = base.voteOrder(starter).getOrNull(updated.signed().size)
        if (next != null) return game.copy(base = base.transferTo(next), finale = updated)
        return game.copy(finale = if (stage == FinaleStage.CLOSE) updated.copy(stage = FinaleStage.CLOSED) else null)
    }
}

private fun CampaignSessionV1.voteOrder(starter: String): List<String> {
    val seats = story.group.heroes.map { it.seat }
    val index = seats.indexOf(starter)
    require(index >= 0)
    return seats.drop(index) + seats.take(index)
}

internal fun CampaignSessionV2.decideFinale(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    require(cmd.verb == CampaignVerb.FINALE)
    if (finale != null) return finale.decide(this, cmd)
    cmd.fields("decision")
    require(cmd.text("decision") == "PROPOSE" && finaleReady(engine))
    return copy(finale = CampaignFinale(FinaleStage.CLOSE, cmd.seat, emptyList(), emptyList()))
}

internal fun CampaignSessionV2.betweenDecisions(): Boolean {
    if (base.pending != null || activity != null || rest != null || rally != null || parleyMind != null) return false
    if (pack?.offer != null || parleys?.pending != null || journey?.awaitingDecision() == true) return false
    return true
}

internal fun CampaignSessionV2.freeForDecision(engine: CampaignBattle): Boolean {
    if (!betweenDecisions()) return false
    if (battle != null && encounter(engine)?.ended != true) return false
    if (party != null && groupEncounter(engine)?.outcome == null) return false
    return true
}

internal fun CampaignSessionV2.finaleReady(engine: CampaignBattle): Boolean {
    if (!freeForDecision(engine)) return false
    val hidden = privateStoryPositions()
    return base.story.history.indices.any { it !in hidden }
}

internal fun CampaignSessionV2.finaleView(closing: CampaignFinale): Map<String, Any?> {
    val story = withPublicHistory().base.story
    val heroes = story.group.heroes.map { mapOf("seat" to it.seat, "name" to it.character) }
    val shared = story.history
    // Anchor both ends and each participant's latest public consequence, in original order.
    val anchors = shared.indices.associateBy { shared[it].hero.seat }.values + listOf(0, shared.lastIndex)
    val memories = anchors.distinct().sorted().map {
        val event = shared[it]
        mapOf("seat" to event.hero.seat, "reply" to event.gm.reply, "development" to event.gm.development)
    }
    val projection = mapOf(
        "stage" to closing.stage,
        "heroes" to heroes,
        "signed" to closing.signed(),
        "words" to closing.words,
        "memories" to memories,
        "place" to story.world.place,
        "minute" to minute,
    )
    return mapOf("revision" to base.revision, "seat" to base.active, "phase" to base.phase, "finale" to projection)
}
