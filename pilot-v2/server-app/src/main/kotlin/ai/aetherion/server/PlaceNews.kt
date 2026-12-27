package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

/** Routing receives names only. Private reports never enter the GM prompt or vector recall. */
internal class PlaceNews(private val game: CampaignSessionV2, line: HeroLine) {
    private val world = game.base.story.world
    private val cast = game.residents
    private val named = cast.mentioned(world, line.words)
    private val available = cast.available().filterNot { cast.ambiguous(world, it) }
    private val addressed = when {
        named.isEmpty() && available.size == 1 -> available.single()
        named.size == 1 -> named.single().takeIf { it in available && it !in cast.excluded(world, line.words) }
        else -> null
    }

    fun topics(): Map<String, String> = when {
        game.placeHistory == null -> emptyMap()
        addressed == null -> mapOf("NEWS_CLARIFY" to "Уточнить собеседника")
        else -> mapOf("NEWS_" + addressed.name to cast.person(addressed, world))
    }

    fun answer(offer: SceneOffer, cmd: CampaignCommand): CampaignSessionV2 {
        require(offer.kind in topics() && offer.development.isEmpty())
        val key = addressed ?: return reply("Уточните, у кого вы спрашиваете о недавних событиях.")
        val track = requireNotNull(game.placeHistory)
        val records = track.known(game.here(), key, game.minute)
        val hearing = Hearing(cmd.operation, cmd.expected + 1, key, game.here(), records.map { it.key() })
        val name = cast.person(key, world).take(68)
        val words = if (records.isEmpty()) {
            "За последние три дня мне нечего добавить из личных наблюдений."
        } else {
            records.joinToString(" ") { it.account }
        }
        return reply("$name — «$words»").copy(placeHistory = track.copy(hearings = track.hearings + hearing))
    }

    private fun reply(words: String) = game.copy(base = game.base.copy(answer = Narration(NarrationKind.ANSWER, words, "")))
}

internal fun CampaignSessionV2.includeLocalChange(tree: ObjectNode) {
    includeHelp(tree)
    val report = placeHistory?.publicChange(here()) ?: return
    tree.putObject("localChange")
        .put("change", report.account)
        .put("opportunity", report.opportunity)
        .put("person", district().resident(report.witness))
        .put("minute", report.minute)
}
