package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** A request for private testimony needs an independent reading even if the first reply was empty. */
internal fun reviewTestimony(first: SceneOffer, context: String, director: StoryPort): SceneOffer {
    if (!first.kind.startsWith("NEWS_") || first.kind == "NEWS_CLARIFY") return first
    val data = trialJson.readTree(context)
    require(first.development.isEmpty() && data.path("newsTopics").has(first.kind))
    val request = publicReview(data, first.kind)
    val raw = director.propose(StoryRole.GM, request.toString())
    val resolved = decodeStory(raw, SceneOffer::class.java)
    require(resolved.development.isEmpty())
    require(resolved.kind == "ANSWER" || (resolved.kind == first.kind && resolved.reply.isEmpty()))
    // This is already the second draft: validate its prose without requesting another repair.
    if (resolved.kind == "ANSWER") {
        val failure = NarrationReview().answerIssue(resolved, 2, DownedNarration(data))
        if (failure == NarrationIssue.RESIDENT_DOWN) {
            return SceneOffer("ANSWER", ResidentPresence.notice(data.at("/group/worldTerms/locale").asText() == "EN").reply, "")
        }
        if (failure != null) throw RejectedNarration(failure)
    }
    return resolved
}

private fun publicReview(data: JsonNode, topic: String): ObjectNode {
    val request = trialJson.createObjectNode()
    val present = request.putObject("present")
    for (key in listOf("place", "opening")) present.set<JsonNode>(key, data.required("world").required(key))
    data.get("localChange")?.let { request.set<JsonNode>("localChange", it) }
    request.set<JsonNode>("people", data.required("people"))
    request.putObject("newsTopics").set<JsonNode>(topic, data.required("newsTopics").required(topic))
    val accounts = data.path("continuity").get("relatedOutcomes") ?: trialJson.createArrayNode()
    request.set<JsonNode>("reviewAccounts", accounts)
    request.set<JsonNode>("recent", data.required("recent"))
    request.set<JsonNode>("current", data.required("current"))
    return request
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
