package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.Attitude
import ai.aetherion.rules.Reception
import ai.aetherion.rules.Skill
import ai.aetherion.rules.TestResult

@JvmRecord
private data class Assessment(val reception: String, val attitude: String, val skill: String, val repeat: String) {
    init {
        require(reception == "UNCLEAR" || Reception.entries.any { it.name == reception })
        require(Attitude.entries.any { it.name == attitude } && repeat in setOf("NEW", "SAME"))
        require(skill in setOf("PERSUASION", "DECEPTION", "INTIMIDATION", "PERFORMANCE"))
    }

    fun terms(offer: ParleyOffer) = InfluenceTerms(
        offer.recipient,
        offer.ceasefire,
        Reception.valueOf(reception),
        Attitude.valueOf(attitude),
        Skill.valueOf(skill),
    )
}

@JvmRecord
private data class ParleyLines(val onAgreement: String, val onRefusal: String) {
    init {
        require(onAgreement.trim() != onRefusal.trim())
        listOf(onAgreement, onRefusal).forEach { line ->
            line.publicLine(150)
            require(line.none(Char::isDigit))
        }
    }
}

private fun argument(words: String) = SceneResidents.normalizeName(words).lowercase().trimEnd('.', '!', '?', '…')

/** Model assessment is prepared outside the transaction. Only the locked transition can spend or roll. */
internal class ParleyDirector(private val engine: CampaignBattle, private val director: StoryPort) {
    fun prepare(game: CampaignSessionV2, cmd: CampaignCommand): () -> CampaignSessionV2 {
        cmd.fields()
        require(cmd.verb == CampaignVerb.CONFIRM || cmd.verb == CampaignVerb.CANCEL)
        val book = requireNotNull(game.parleys)
        val offer = requireNotNull(book.pending)
        val cleared = game.copy(parleys = book.copy(pending = null))
        if (offer.waiting.isNotEmpty()) return { vote(cleared, offer, cmd.verb == CampaignVerb.CONFIRM) }
        if (cmd.verb == CampaignVerb.CANCEL) return { cleared }
        val failures = book.failed(game, offer)
        val gm = assess(game, offer, failures)
        if (gm.reception == "UNCLEAR") return { cleared.askAgain("Что именно вы просите и каким способом? Действие сохранено.") }
        val repeated = failures.isNotEmpty() &&
            (
                gm.repeat == "SAME" || failures.any { argument(it.getValue("words")) == argument(offer.line.words) }
                )
        if (repeated) return { cleared.askAgain("Этот довод уже не сработал. Попробуйте иной подход или дождитесь окончания суток.") }
        val terms = gm.terms(offer)
        val lines = voice(game, offer, gm.skill)
        return { resolve(cleared, offer, cmd, terms, lines) }
    }

    private fun assess(game: CampaignSessionV2, offer: ParleyOffer, failures: List<Map<String, String>>): Assessment {
        val story = game.base.story
        val fields = mapOf(
            "words" to offer.line.words,
            "person" to game.residents.person(offer.recipient, story.world),
            "need" to game.residents.need(offer.recipient, story.world),
            "place" to story.world.place,
            "hero" to story.group.heroes.single { it.seat == offer.line.seat }.character,
            "ceasefire" to offer.ceasefire,
            "previousFailures" to failures,
            "recent" to game.residentNegotiations(offer.recipient),
        )
        val request = trialJson.writeValueAsString(mapOf("influence" to fields))
        val reply = director.propose(StoryRole.TACTIC, request)
        return modelOutput { decodeStory(reply, Assessment::class.java) }
    }

    // Build an independent public projection. Never reuse the assessment tree or a model-authored summary.
    private fun voice(game: CampaignSessionV2, offer: ParleyOffer, approach: String): ParleyLines {
        val story = game.base.story
        val public = mapOf(
            "quoteFromHero" to mapOf(
                "author" to story.group.heroes.single { it.seat == offer.line.seat }.character,
                "words" to offer.line.words,
            ),
            "replyByResident" to game.residents.person(offer.recipient, story.world),
            "place" to story.world.place,
            "ceasefire" to offer.ceasefire,
            "approach" to approach,
        )
        val request = trialJson.writeValueAsString(mapOf("parleyVoice" to public))
        val reply = director.propose(StoryRole.TACTIC, request)
        return modelOutput { decodeStory(reply, ParleyLines::class.java) }
    }

    private fun resolve(
        game: CampaignSessionV2,
        offer: ParleyOffer,
        cmd: CampaignCommand,
        terms: InfluenceTerms,
        lines: ParleyLines,
    ): CampaignSessionV2 {
        val current = game.groupEncounter(engine)
        if (current == null) {
            val duel = engine.act(game.sheet(engine.armorTable), requireNotNull(game.battle), BattleOrder.INFLUENCE, terms)
            val next = game.withEncounter(game.base, duel)
            return next.remember(cmd, terms, offer.line, lines, duel.frame.state.test)
        }
        val after = engine.group.act(game, current, "INFLUENCE", terms)
        val next = game.withParty(after).remember(cmd, terms, offer.line, lines, after.frame.state.test)
        if (!terms.ceasefire || !after.canRatify()) return next
        val voters = after.voters()
        if (voters.isEmpty()) return next.withParty(engine.group.act(next, after, "RATIFY"))
        return next.handOver(offer.copy(waiting = voters))
    }

    private fun vote(game: CampaignSessionV2, offer: ParleyOffer, yes: Boolean): CampaignSessionV2 {
        val voters = offer.waiting.drop(1)
        if (yes && voters.isNotEmpty()) return game.handOver(offer.copy(waiting = voters))
        val author = offer.line.seat
        val returned = game.copy(base = game.base.transferTo(author))
        val before = requireNotNull(returned.groupEncounter(engine))
        val verdict = if (yes) "RATIFY" else "VETO"
        val next = returned.withParty(engine.group.act(returned, before, verdict))
        val base = next.base.copy(phase = CampaignPhase.HANDOFF, answer = null, lastRoll = null)
        return next.copy(base = if (yes) base else base.noteVeto())
    }
}

private fun CampaignSessionV1.noteVeto(): CampaignSessionV1 {
    val entry = story.history.last()
    val outcome = entry.gm.copy(development = entry.gm.development + " Согласия всех участников нет, бой продолжается.")
    return copy(story = story.copy(history = story.history.dropLast(1) + entry.copy(gm = outcome)))
}

private fun CampaignSessionV2.handOver(offer: ParleyOffer) =
    copy(base = base.transferTo(offer.waiting.first()), parleys = requireNotNull(parleys).copy(pending = offer))

private fun CampaignSessionV2.askAgain(text: String) = copy(base = base.copy(answer = Narration(NarrationKind.ASK, text, "")))

private fun CampaignSessionV2.remember(
    cmd: CampaignCommand,
    terms: InfluenceTerms,
    line: HeroLine,
    lines: ParleyLines,
    test: TestResult?,
): CampaignSessionV2 {
    val agreed = terms.reception == Reception.WILLING || test?.success == true
    val book = requireNotNull(parleys)
    val entry = ParleyAttempt(cmd.operation, cmd.expected + 1, minute, base.story.history.size, here(), terms, agreed, test?.total)
    val person = residents.person(terms.recipient, base.story.world).take(120)
    val words = if (agreed) lines.onAgreement else lines.onRefusal
    val outcome = if (agreed) "Просьба принята." else "Просьба отклонена."
    val result = describeTest(test)
    val peace = if (terms.ceasefire && agreed && battle != null) " Бой завершён по согласию." else ""
    val updated = if (ParleyQuote.attributable(line.words, words)) {
        record(line, "$person — «$words»", "$outcome $result$peace")
    } else {
        record(line, "$person. $outcome", "$result$peace")
    }
    return copy(base = updated, parleys = book.copy(attempts = book.attempts + entry))
}

private fun describeTest(test: TestResult?) = when {
    test == null -> "Без броска."
    test.automaticFailure -> "Автоматический провал."
    else -> "Проверка Харизмы — " + test.total + " против Сл " + test.targetNumber + "."
}

/** Only encounters witnessed by this resident may inform their response. */
private fun CampaignSessionV2.residentNegotiations(recipient: ResidentKey) =
    parleys?.attempts.orEmpty().filter { it.place == here() && it.terms.recipient == recipient }.takeLast(3)
        .map { base.story.history[it.position] }
