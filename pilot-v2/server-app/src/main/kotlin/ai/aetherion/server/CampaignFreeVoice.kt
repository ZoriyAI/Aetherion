package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode

/** A free declaration authorizes a response from the world, never a new move by another player. */
internal object CampaignFreeVoice {
    private val speech = Regex(
        """^[^.!?«»"“”]{0,150}(?<![\p{L}\p{N}_])(?:говорит|сказал[аи]?|произн[её]сл?[аи]?|""" +
            """спрашивает|отвечает|says|said|asks|replies)\s*[:,]?\s*[«"“]""",
        RegexOption.IGNORE_CASE,
    )
    private val direct = Regex("""^\s*:\s*[«"“]""")

    private val statementStart = Regex("""(?:^|[.!?…;])["”»’)]*\s*(?:[—–-]\s*)?$""")
    private val temporalClause = Regex(
        """(?:^|[,;.!?…—])\s*(?:когда|после того как|как только|when|after|as soon as)\s+$""",
        RegexOption.IGNORE_CASE,
    )
    private val predicate = Regex("""^\s+\p{L}""")

    fun checked(line: HeroLine, context: String, group: Company, raw: String, director: StoryPort, source: String): Narration {
        if (line.kind != MoveKind.FREE) return decodeStory(raw, Narration::class.java)
        val data = trialJson.readTree(context) as ObjectNode
        val visible = data.path("recent").map { it.path("gm").path("development").asText() }
        val recent = if (context == source) visible else developments(source)
        val previous = recent + listOfNotNull(data.at("/accountFocus/development").textValue())
        fun invalid(answer: Narration) = speaksForHero(answer, group) || copiedExchange(answer, line, previous)
        val offer = proposal(raw, data)
        if (ready(offer, data)) {
            val first = Narration(NarrationKind.valueOf(offer.kind), offer.reply, offer.development)
            if (!invalid(first)) return first
        }
        data.put("premise", group.premise)
        data.set<ObjectNode>("consequences", trialJson.valueToTree(visible))
        data.remove(listOf("group", "recent"))
        data.put("worldResponseOnly", true)
        if (data.has("accountFocus")) data.remove(listOf("consequences", "continuity"))
        val second = director.propose(StoryRole.GM, data.toString())
        return modelOutput {
            val next = proposal(second, data)
            val result = Narration(NarrationKind.valueOf(next.kind), next.reply, next.development)
            require(!invalid(result))
            result
        }
    }

    // A mixed outcome (e.g. RULE plus an agreement) must be resolved before the check planner sees it.
    private fun ready(offer: SceneOffer, data: ObjectNode): Boolean {
        if (offer.kind == "SCENE") return offer.development.isNotBlank()
        return !data.has("accountFocus") || offer.development.isEmpty()
    }

    // A reminder may vary the resident's voice, but its recorded terms come from the public source verbatim.
    private fun proposal(raw: String, data: ObjectNode): SceneOffer {
        val offer = decodeStory(raw, SceneOffer::class.java)
        if (!data.path("resumeAccount").asBoolean()) return offer
        require(offer.development.isEmpty())
        if (offer.kind == "ASK") return offer
        require(offer.kind == "SCENE")
        return offer.copy(development = data.required("accountFocus").required("development").textValue())
    }

    private fun developments(source: String) = trialJson.readTree(source).path("recent").map { it.at("/gm/development").asText() }

    // A repeated observation alone can be true. Reject the combination with a copied player declaration.
    private fun copiedExchange(answer: Narration, line: HeroLine, previous: List<String>): Boolean {
        if (answer.kind != NarrationKind.SCENE || answer.development !in previous) return false
        val words = SceneResidents.normalizeName(line.words).lowercase().trimEnd('.', '!', '?')
        val reply = SceneResidents.normalizeName(answer.reply).lowercase().trimEnd('.', '!', '?')
        if (words == reply) return true
        if (reply.substringBefore(' ') !in setOf("я", "i", "мы", "we")) return false
        return words.endsWith(" " + reply.substringAfter(' '))
    }

    private fun speaksForHero(narration: Narration, group: Company): Boolean {
        val fields = listOf(narration.reply, narration.development).map { SceneResidents.normalizeName(it) }
        return group.heroes.any { hero ->
            val literal = Regex.escape(SceneResidents.normalizeName(hero.character))
            val name = Regex("(?<![\\p{L}\\p{N}_])$literal(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE)
            fields.any { text ->
                name.findAll(text).any { match ->
                    val suffix = text.substring(match.range.last + 1)
                    val prefix = text.take(match.range.first)
                    val subject = narration.kind == NarrationKind.SCENE &&
                        (statementStart.containsMatchIn(prefix) || temporalClause.containsMatchIn(prefix)) &&
                        predicate.containsMatchIn(suffix)
                    subject || direct.containsMatchIn(suffix) || speech.containsMatchIn(suffix)
                }
            }
        }
    }
}
