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
        val repetition = CompanionRepetition(line, data, source)
        val review = NarrationReview()
        fun validate(answer: Narration) = issue(answer, group, line, previous, repetition)
        val (first, issue) = review.inspect(raw, data, 1, ::validate)
        if (first != null) return first
        data.set<ObjectNode>("consequences", trialJson.valueToTree(visible))
        keepProjectedContext(data, group)
        data.put("narrationIssue", requireNotNull(issue).name)
        val second = director.propose(StoryRole.GM, data.toString())
        return modelOutput {
            repaired(review.inspect(second, data, 2, ::validate), group, line, data, repetition)
        }
    }

    private fun issue(answer: Narration, group: Company, line: HeroLine, previous: List<String>, repetition: CompanionRepetition) = when {
        authorsHero(answer, group) -> NarrationIssue.HERO_ACTION
        copiedExchange(answer, line, previous) -> NarrationIssue.REPEATED_EXCHANGE
        repetition.repeats(answer) -> NarrationIssue.REPEATED_EXCHANGE
        else -> null
    }

    /** Exhausted directed replies end explicitly; no discarded proposal can become a played scene. */
    private fun repaired(
        inspection: Pair<Narration?, NarrationIssue?>,
        group: Company,
        line: HeroLine,
        data: ObjectNode,
        repetition: CompanionRepetition,
    ): Narration {
        val (result, rejected) = inspection
        if (result != null) return result
        if (rejected == NarrationIssue.RESIDENT_DOWN) return ResidentPresence.notice(group.worldTerms?.locale == "EN")
        if (rejected == NarrationIssue.HERO_ACTION) CompanionSpeech.clarify(group, line, data)?.let { return it }
        if (repetition.directed && rejected == NarrationIssue.REPEATED_EXCHANGE) return repetition.unavailable(group)
        throw RejectedNarration(requireNotNull(rejected))
    }

    /**
     * Thread choices keep their narrow context and bypass the FREE planner. [DownedNarration]
     * still constrains both prose fields on both attempts; exhausted repair rejects the command
     * before [CampaignSpeech] can persist a decision or a fabricated consequence.
     */
    private fun confirmedOrQuestion(line: HeroLine, context: String, raw: String, director: StoryPort): Narration {
        val first = decodeStory(raw, Narration::class.java)
        if (line.thread == null) return first
        val data = trialJson.readTree(context) as ObjectNode
        val down = DownedNarration(data)
        fun issue(answer: Narration): NarrationIssue? = when {
            down.contradicts(answer.reply) || down.contradicts(answer.development) -> NarrationIssue.RESIDENT_DOWN
            PlayerNarrationGuard.authorsAction(answer) -> NarrationIssue.HERO_ACTION
            else -> null
        }
        val rejected = issue(first) ?: return first
        data.put("narrationIssue", rejected.name)
        val second = decodeStory(director.propose(StoryRole.GM, data.toString()), Narration::class.java)
        issue(second)?.let { throw RejectedNarration(it) }
        return second
    }

    private fun keepProjectedContext(data: ObjectNode, group: Company) {
        if (!data.has("tableReply")) data.put("premise", group.premise)
        // The public projection already excludes private exchanges. Keep its replies as well as consequences.
        // Never rebuild from the unfiltered group or reintroduce terms hidden by the account review.
        if (!data.at("/group/worldTerms").isObject) data.remove("group")
        val settled = data.has("accountFocus") && !data.has("reportedSpeech")
        if (settled || data.path("recent").isEmpty) data.remove("recent")
        data.put("worldResponseOnly", true)
        if (data.has("accountFocus")) data.remove(listOf("consequences", "continuity"))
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
