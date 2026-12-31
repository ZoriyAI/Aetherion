package ai.aetherion.server

import com.fasterxml.jackson.annotation.JsonInclude
import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.databind.DeserializationContext
import com.fasterxml.jackson.databind.JsonDeserializer
import com.fasterxml.jackson.databind.annotation.JsonDeserialize

/** Words at the table refer to either an earlier public outcome or another player in this campaign. */
@JvmRecord
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonDeserialize(using = PublicRemarkReader::class)
internal data class PublicRemark(
    val position: Int,
    val source: Int?,
    val addressedTo: String? = null,
    val withAction: Boolean? = null,
    val replyTo: Int? = null,
) {
    init {
        require(listOfNotNull(source, addressedTo, replyTo).size == 1)
        require(withAction == null || (withAction && addressedTo != null))
    }
}

/** Only speech without an independent outcome is excluded from growth, initiative, recall and adjudication. */
internal fun CampaignSessionV2.statementPositions(): Set<Int> =
    remarks.orEmpty().filter { it.withAction == null }.mapTo(mutableSetOf()) { it.position }

/** Preserve both original two-field encodings. The action marker is allowed only on an explicit address. */
internal class PublicRemarkReader : JsonDeserializer<PublicRemark>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): PublicRemark {
        val node = context.readTree(parser)
        require(node.isObject && node.path("position").isInt)
        val position = node.path("position").intValue()
        val action = node.has("withAction")
        require(node.size() == if (action) 3 else 2)
        if (!action && node.path("source").isInt) return PublicRemark(position, node.path("source").intValue())
        if (!action && node.path("replyTo").isInt) return PublicRemark(position, source = null, replyTo = node.path("replyTo").intValue())
        val seat = requireNotNull(node.path("addressedTo").textValue())
        if (!action) return PublicRemark(position, source = null, addressedTo = seat)
        require(node.path("withAction").isBoolean && node.path("withAction").booleanValue())
        return PublicRemark(position, source = null, addressedTo = seat, withAction = true)
    }
}

/** Validate canonical saved history only; observer projections may omit private exchanges without renumbering these references. */
internal fun CampaignSessionV2.validateRemarks() {
    validatePendingAddress()
    val records = remarks ?: return
    require(records.isNotEmpty())
    val positions = records.map { it.position }
    require(positions == positions.distinct().sorted())
    val marked = statementPositions()
    val history = base.story.history
    val hidden = privateStoryPositions()
    for ((index, record) in records.withIndex()) {
        require(record.position in history.indices && record.position !in hidden)
        val declaration = history[record.position]
        base.story.requireSeat(declaration.hero)
        require(declaration.hero.kind == MoveKind.FREE && declaration.gm.kind == NarrationKind.SCENE)
        val source = record.source
        if (record.replyTo != null) {
            record.verifyReply(records.getOrNull(index - 1), declaration.hero)
        } else if (source == null) {
            record.verifyRecipient(base.story.group, declaration.hero)
        } else {
            require(source in 0 until record.position && source !in marked && source !in hidden)
            require(history[source].gm.kind == NarrationKind.SCENE)
        }
    }
    validateGrowthWithoutSpeech(marked)
}

private fun CampaignSessionV2.validateGrowthWithoutSpeech(marked: Set<Int>) {
    growth?.evidence?.let { require(it !in marked) }
    require(growth?.pending.orEmpty().none { it in marked })
    require(growth?.thirdWindow?.positions().orEmpty().none { it in marked })
    require(growth?.fourthWindow?.positions().orEmpty().none { it in marked })
    require(growth?.fifthWindow?.positions().orEmpty().none { it in marked })
}

/** Only the explicit addressee may compare a reply with the immediately preceding statement. */
private fun PublicRemark.verifyReply(prior: PublicRemark?, line: HeroLine) {
    requireNotNull(prior)
    require(replyTo == position - 1 && prior.position == replyTo)
    require(prior.addressedTo == line.seat)
}

/** Match the historical name to the original seat. Later resident changes must not rewrite a valid address. */
private fun PublicRemark.verifyRecipient(group: Company, line: HeroLine) {
    val target = if (withAction == true) {
        CompanionSpeech.actionRecipient(group, line, clarification = true)
    } else {
        CompanionSpeech.addressedHero(group, line)
    }
    require(requireNotNull(target).seat == addressedTo)
}
