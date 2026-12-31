package ai.aetherion.server

/**
 * Page committed public FREE/SCENE exchanges without consulting the GM or modifying the campaign.
 * Filter canonical privacy and statement positions before counting or numbering: public ordinals
 * are contiguous and disclose neither hidden history gaps nor internal append positions.
 * [PersonalPageRequest] and TurnDispatcher retain authority over active-seat/revision/phase checks.
 */
internal class PublicChronicleLog(private val game: CampaignSessionV2) {
    fun view(requested: Int?): Map<String, Any> {
        val excluded = game.privateStoryPositions() + game.statementPositions()
        val public = game.base.story.history.filterIndexed { position, entry ->
            position !in excluded && entry.hero.kind == MoveKind.FREE && entry.gm.kind == NarrationKind.SCENE
        }
        val total = public.size
        if (total == 0 && requested == null) return emptyMap()
        val page = requested ?: 1
        val pages = (total + HISTORY_PAGE_SIZE - 1) / HISTORY_PAGE_SIZE
        require(page in 1..pages)
        val first = (page - 1) * HISTORY_PAGE_SIZE
        val entries = public.asReversed().drop(first).take(HISTORY_PAGE_SIZE).mapIndexed { index, entry ->
            mapOf(
                "number" to total - first - index,
                "seat" to entry.hero.seat,
                "words" to entry.hero.words,
                "reply" to entry.gm.reply,
                "development" to entry.gm.development,
            )
        }
        return mapOf("chronicleLog" to mapOf("page" to page, "pages" to pages, "total" to total, "entries" to entries))
    }
}
