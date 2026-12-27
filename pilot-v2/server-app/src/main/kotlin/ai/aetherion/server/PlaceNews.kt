package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** A filled-in answer and a request to reveal testimony disagree. Never supply the unused testimony for review. */
internal fun reviewNewsConflict(first: SceneOffer, context: String, director: StoryPort): SceneOffer {
    if (!first.kind.startsWith("NEWS_") || first.reply.isEmpty()) return first
    val data = trialJson.readTree(context)
    require(first.development.isEmpty() && data.path("newsTopics").has(first.kind))
    val accounts = data.path("continuity").path("relatedOutcomes")
    if (accounts.isEmpty) return first
    val request = trialJson.createObjectNode()
    for (key in listOf("people", "newsTopics", "recent")) request.set<JsonNode>(key, data.required(key))
    request.set<JsonNode>("reviewAccounts", accounts)
    request.set<JsonNode>("current", data.required("current"))
    val raw = director.propose(StoryRole.GM, request.toString())
    val resolved = decodeStory(raw, SceneOffer::class.java)
    require(resolved.development.isEmpty())
    require(resolved.kind == "ANSWER" || (resolved.kind == first.kind && resolved.reply.isEmpty()))
    return resolved
}

/** Routing receives names only. Private reports never enter the GM prompt or vector recall. */
internal class PlaceNews(private val game: CampaignSessionV2, line: HeroLine) {
    private val world = game.base.story.world
    private val cast = game.residents
    private val addressed = cast.questionWitness(world, line.words)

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
