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
    private val predicate = Regex("""^\s+\p{L}""")

    fun checked(line: HeroLine, context: String, group: Company, raw: String, director: StoryPort): Narration {
        if (line.kind != MoveKind.FREE) return decodeStory(raw, Narration::class.java)
        val data = trialJson.readTree(context) as ObjectNode
        val previous = data.path("recent").map { it.path("gm").path("development").asText() }
        fun invalid(answer: Narration) = speaksForHero(answer, group) || copiedExchange(answer, line, previous)
        val offer = decodeStory(raw, SceneOffer::class.java)
        if (offer.kind != "SCENE" || offer.development.isNotBlank()) {
            val first = Narration(NarrationKind.valueOf(offer.kind), offer.reply, offer.development)
            if (!invalid(first)) return first
        }
        data.put("premise", group.premise)
        data.set<ObjectNode>("consequences", trialJson.valueToTree(previous))
        data.remove(listOf("group", "recent"))
        data.put("worldResponseOnly", true)
        val second = director.propose(StoryRole.GM, data.toString())
        return modelOutput {
            val result = decodeStory(second, Narration::class.java)
            require(!invalid(result))
            result
        }
    }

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
                    val subject = narration.kind == NarrationKind.SCENE &&
                        statementStart.containsMatchIn(text.take(match.range.first)) &&
                        predicate.containsMatchIn(suffix)
                    subject || direct.containsMatchIn(suffix) || speech.containsMatchIn(suffix)
                }
            }
        }
    }
}
