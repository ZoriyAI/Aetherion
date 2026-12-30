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
internal data class PublicRemark(val position: Int, val source: Int?, val addressedTo: String? = null) {
    init {
        require((source == null) != (addressedTo == null))
    }
}

/** Preserve the old two-integer representation and reject mixed, null or coerced references. */
internal class PublicRemarkReader : JsonDeserializer<PublicRemark>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): PublicRemark {
        val node = context.readTree(parser)
        require(node.isObject && node.size() == 2 && node.path("position").isInt)
        val position = node.path("position").intValue()
        if (node.path("source").isInt) return PublicRemark(position, node.path("source").intValue())
        val seat = requireNotNull(node.path("addressedTo").textValue())
        return PublicRemark(position, source = null, addressedTo = seat)
    }
}

/** Validate canonical saved history only; observer projections may omit private exchanges without renumbering these references. */
internal fun CampaignSessionV2.validateRemarks() {
    val records = remarks ?: return
    require(records.isNotEmpty())
    val positions = records.map { it.position }
    require(positions == positions.distinct().sorted())
    val marked = positions.toSet()
    val history = base.story.history
    val hidden = privateStoryPositions()
    for (record in records) {
        require(record.position in history.indices && record.position !in hidden)
        val declaration = history[record.position]
        base.story.requireSeat(declaration.hero)
        require(declaration.hero.kind == MoveKind.FREE && declaration.gm.kind == NarrationKind.SCENE)
        val source = record.source
        if (source == null) {
            val target = requireNotNull(CompanionSpeech.addressedHero(base.story.group, declaration.hero))
            require(target.seat == record.addressedTo)
        } else {
            require(source in 0 until record.position && source !in marked && source !in hidden)
            require(history[source].gm.kind == NarrationKind.SCENE)
        }
    }
    growth?.evidence?.let { require(it !in marked) }
    require(growth?.pending.orEmpty().none { it in marked })
    require(growth?.thirdWindow?.positions().orEmpty().none { it in marked })
    require(growth?.fourthWindow?.positions().orEmpty().none { it in marked })
    require(growth?.fifthWindow?.positions().orEmpty().none { it in marked })
}
