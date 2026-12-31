package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

/** One displayed GM answer, with no authority over the present state of the world. */
@JvmRecord
internal data class SeatReply(val reply: String, val atRevision: Long) {
    init {
        reply.publicLine()
        require(atRevision > 0)
    }
}

/** A seat belongs to this game's roster even before its character sheet is ready. */
internal fun CampaignSessionV2.validateSeatReplies() {
    val replies = seatReplies ?: return
    val seats = base.story.group.heroes.map { it.seat }
    require(replies.isNotEmpty() && seats.containsAll(replies.keys))
    require(replies.values.all { it.atRevision <= base.revision })
    require(replies.values.map { it.atRevision }.distinct().size == replies.size)
}

/** Called on a checked answer before the dispatcher appends its single receipt. */
internal fun CampaignSessionV2.rememberReply(line: HeroLine): CampaignSessionV2 {
    require(line.kind == MoveKind.QUESTION && line.seat == base.active && base.phase == CampaignPhase.PLAY)
    val answer = requireNotNull(base.answer)
    require(answer.kind == NarrationKind.ANSWER)
    val quote = SeatReply(answer.reply, base.revision + 1)
    return copy(seatReplies = seatReplies.orEmpty() + (base.active to quote))
}

/** Same-seat memory is separate from public chronology and from the immediate continuation marker. */
internal fun CampaignSessionV2.includeSeatReply(tree: ObjectNode, line: HeroLine) {
    if (line.kind != MoveKind.QUESTION || line.seat != base.active || base.phase != CampaignPhase.PLAY) return
    tree.put("personalQuestionView", true)
    tree.put("offerPersonalRecall", true)
}

/** Resolve only an offered selector; the model has no say in whose reply is read or its contents. */
internal fun CampaignSessionV2.personalRecall(line: HeroLine, offer: SceneOffer, context: String): CampaignSessionV2 {
    require(line.kind == MoveKind.QUESTION && line.seat == base.active && base.phase == CampaignPhase.PLAY)
    require(offer.kind == "MY_LAST_REPLY" && offer.reply.isEmpty() && offer.development.isEmpty())
    require(trialJson.readTree(context).path("offerPersonalRecall").asBoolean(false))
    val english = base.story.group.worldTerms?.locale == "EN"
    val quote = seatReplies?.get(base.active)
    val text = if (quote == null) {
        if (english) {
            "You have no earlier personal reply to recall. You can ask again."
        } else {
            "У вашего героя нет сохранённого ответа. Можно переспросить."
        }
    } else {
        val prefix = if (english) "Earlier reply: " else "Прежний ответ вам: "
        if (prefix.length + quote.reply.length <= PUBLIC_LINE_LIMIT) prefix + quote.reply else quote.reply
    }
    return copy(base = base.copy(answer = Narration(NarrationKind.ANSWER, text, "")))
}

/** Both battle forms share answer validation and private lookup without advancing combat. */
internal fun CampaignSessionV2.battleReply(line: HeroLine, context: ObjectNode, raw: String): CampaignSessionV2 = modelOutput {
    val offer = decodeStory(raw, SceneOffer::class.java)
    if (offer.kind == "MY_LAST_REPLY") {
        personalRecall(line, offer, context.toString())
    } else {
        require(offer.kind == "ANSWER")
        val answer = Narration(NarrationKind.ANSWER, offer.reply, offer.development)
        copy(base = base.copy(answer = answer)).rememberReply(line)
    }
}
