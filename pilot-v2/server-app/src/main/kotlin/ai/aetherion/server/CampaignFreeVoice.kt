package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode

/** A named quotation invented for a hero cannot become evidence, even in a free scene. */
internal object CampaignFreeVoice {
    private val speech = Regex(
        """^[^.!?«»"“”]{0,150}(?<![\p{L}\p{N}_])(?:говорит|сказал[аи]?|произн[её]сл?[аи]?|""" +
            """спрашивает|отвечает|says|said|asks|replies)\s*[:,]?\s*[«"“]""",
        RegexOption.IGNORE_CASE,
    )
    private val direct = Regex("""^\s*:\s*[«"“]""")

    fun checked(line: HeroLine, context: String, group: Company, first: Narration, director: StoryPort): Narration {
        if (line.kind != MoveKind.FREE || !attributesSpeech(first, group)) return first
        val data = trialJson.readTree(context) as ObjectNode
        val compact = data.retain(listOf("current", "world", "people", "localChange", "restMinutesElapsed"))
        compact.put("worldResponseOnly", true)
        val second = director.propose(StoryRole.GM, compact.toString())
        return modelOutput {
            val result = decodeStory(second, Narration::class.java)
            require(!attributesSpeech(result, group))
            result
        }
    }

    private fun attributesSpeech(narration: Narration, group: Company): Boolean {
        val fields = listOf(narration.reply, narration.development).map { SceneResidents.normalizeName(it) }
        return group.heroes.any { hero ->
            val literal = Regex.escape(SceneResidents.normalizeName(hero.character))
            val name = Regex("(?<![\\p{L}\\p{N}_])$literal(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE)
            fields.any { text ->
                name.findAll(text).any { match ->
                    val suffix = text.substring(match.range.last + 1)
                    direct.containsMatchIn(suffix) || speech.containsMatchIn(suffix)
                }
            }
        }
    }
}
