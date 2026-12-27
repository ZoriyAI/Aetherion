package ai.aetherion.server

/** Canonical zero-based positions identify words at the table and their public source, never a new world outcome. */
@JvmRecord
internal data class PublicRemark(val position: Int, val source: Int)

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
        require(record.position in history.indices && record.source in history.indices)
        require(record.source < record.position && record.source !in marked)
        require(record.position !in hidden && record.source !in hidden)
        val declaration = history[record.position]
        base.story.requireSeat(declaration.hero)
        require(declaration.hero.kind == MoveKind.FREE && declaration.gm.kind == NarrationKind.SCENE)
        require(history[record.source].gm.kind == NarrationKind.SCENE)
    }
    growth?.evidence?.let { require(it !in marked) }
    require(growth?.pending.orEmpty().none { it in marked })
}
