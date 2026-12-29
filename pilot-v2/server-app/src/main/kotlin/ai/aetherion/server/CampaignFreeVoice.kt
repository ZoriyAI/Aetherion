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

    private val statementStart = Regex("""(?:^|[.!?…;—–])["”»’)]*\s*(?:[—–-]\s*)?$""")
    private val temporalClause = Regex(
        """(?:^|[,;.!?…—])\s*(?:когда|после того как|как только|when|after|as soon as)\s+$""",
        RegexOption.IGNORE_CASE,
    )
    private val predicate = Regex("""^\s+\p{L}""")
    private val conjunction = Regex(""",\s*(?:но|а|и|but|and|while)\s+$""", RegexOption.IGNORE_CASE)
    private val decision = Regex(
        """^\s+(?:(?:молча|сразу|тихо|уже|тут же|тихонько|silently|quietly|immediately|already|has)\s+){0,2}""" +
            """(?:стоит|вста[её]т|загораживает|преграждает|перекрывает|подходит|отступает|""" +
            """соглашается|согласил(?:ся|ась)|принимает|принял[а]?|отказывается|обещает|решает|подписывает|""" +
            """stands?|steps?|blocks?|moves?|approaches|retreats?|agrees?|agreed|accepts?|accepted|""" +
            """refuses?|refused|declines?|declined|promises?|promised|decides?|decided|signs?|signed)(?![\p{L}\p{N}_])""",
        RegexOption.IGNORE_CASE,
    )

    fun checked(line: HeroLine, context: String, group: Company, raw: String, director: StoryPort, source: String): Narration {
        if (line.kind != MoveKind.FREE) return confirmedOrQuestion(line, context, raw, director)
        val data = trialJson.readTree(context) as ObjectNode
        val visible = data.path("recent").map { it.path("gm").path("development").asText() }
        val recent = if (context == source) visible else developments(source)
        val previous = recent + listOfNotNull(data.at("/accountFocus/development").textValue())
        val offer = proposal(raw, data)
        if (ready(offer)) {
            val first = Narration(NarrationKind.valueOf(offer.kind), offer.reply, offer.development)
            if (!authorsHero(first, group) && !copiedExchange(first, line, previous)) return first
        }
        data.put("premise", group.premise)
        data.set<ObjectNode>("consequences", trialJson.valueToTree(visible))
        keepProjectedContext(data)
        val second = director.propose(StoryRole.GM, data.toString())
        return modelOutput {
            val next = proposal(second, data)
            require(ready(next))
            val result = Narration(NarrationKind.valueOf(next.kind), next.reply, next.development)
            if (authorsHero(result, group)) {
                requireNotNull(CompanionSpeech.clarify(group, line))
            } else {
                require(!copiedExchange(result, line, previous))
                result
            }
        }
    }

    // Thread choices have a deliberately narrower context and never enter the FREE planner.
    private fun confirmedOrQuestion(line: HeroLine, context: String, raw: String, director: StoryPort): Narration {
        val first = decodeStory(raw, Narration::class.java)
        if (line.thread == null || !PlayerNarrationGuard.authorsAction(first)) return first
        return decodeStory(director.propose(StoryRole.GM, context), Narration::class.java)
    }

    private fun keepProjectedContext(data: ObjectNode) {
        // The public projection already excludes private exchanges. Keep its replies as well as consequences.
        // Never rebuild from the unfiltered group or reintroduce terms hidden by the account review.
        if (!data.at("/group/worldTerms").isObject) data.remove("group")
        val settled = data.has("accountFocus") && !data.has("reportedSpeech")
        if (settled || data.path("recent").isEmpty) data.remove("recent")
        data.put("worldResponseOnly", true)
        if (data.has("accountFocus")) data.remove(listOf("consequences", "continuity"))
    }

    // A mixed outcome (e.g. RULE plus an agreement) must be resolved before the check planner sees it.
    private fun ready(offer: SceneOffer): Boolean {
        if (!offer.reply.isPublicLine()) return false
        if (offer.kind == "SCENE") return offer.development.isPublicLine()
        // ANSWER belongs to QUESTION. Suspending a FREE observation on it strands the next player's turn.
        return offer.kind in setOf("ASK", "RULE") && offer.development.isEmpty()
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

    private fun authorsHero(answer: Narration, group: Company) = PlayerNarrationGuard.authorsAction(answer) || speaksForHero(answer, group)

    private fun speaksForHero(narration: Narration, group: Company): Boolean {
        val fields = listOf(narration.reply, narration.development).map { SceneResidents.normalizeName(it) }
        return group.heroes.any { hero ->
            val literal = Regex.escape(SceneResidents.normalizeName(hero.character))
            val name = Regex("(?<![\\p{L}\\p{N}_])$literal(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE)
            fields.any { text ->
                name.findAll(text).any { match ->
                    val suffix = text.substring(match.range.last + 1)
                    val prefix = text.take(match.range.first)
                    val subject = narration.kind == NarrationKind.SCENE && assignsAction(prefix, suffix)
                    subject || direct.containsMatchIn(suffix) || speech.containsMatchIn(suffix)
                }
            }
        }
    }

    private fun isQuestion(suffix: String) = suffix.firstOrNull { it in ".!?…" } == '?'

    private fun assignsAction(prefix: String, suffix: String): Boolean {
        if (conjunction.containsMatchIn(prefix)) return decision.containsMatchIn(suffix) && !isQuestion(suffix)
        return predicate.containsMatchIn(suffix) && (statementStart.containsMatchIn(prefix) || temporalClause.containsMatchIn(prefix))
    }
}
