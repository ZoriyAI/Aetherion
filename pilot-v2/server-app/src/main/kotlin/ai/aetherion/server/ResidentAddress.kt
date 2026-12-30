package ai.aetherion.server

/**
 * Clarifies an ordinal occupation address without assigning a resident or committing an action.
 * [ResidentRoles] owns the public descriptions; [SceneResidents] owns identities and availability.
 * A role-relative ordinal cannot be interpreted as a slot in the complete cast.
 *
 * This deliberately narrow RU/EN grammar covers direct requests, not general intent recognition.
 * It ignores quoted passages, known names and historical saves without roles. Word inflection
 * matching is only evidence to ask a question, never evidence to choose a person or grant a service.
 * Unrecognized paraphrases and synonyms remain with the GM; there is no profession dictionary.
 */
internal object ResidentAddress {
    private val request = Regex(
        """^(?:(?:я\s+)?(?:прошу|спрашиваю|расспрашиваю|зову|обращаюсь\s+к|говорю\s+с|хочу\s+спросить)\s+|(?:i\s+)?(?:ask|request|approach|address|speak\s+to|talk\s+to)\s+(?:the\s+)?)(?:перв(?:ого|ому|ым)|втор(?:ого|ому|ым)|трет(?:ьего|ьему|ьим)|четверт(?:ого|ому|ым)|пят(?:ого|ому|ым)|first|second|third|fourth|fifth)\s+([\p{L}]+)(?=$|[\s,.:;!?])""",
        RegexOption.IGNORE_CASE,
    )
    private val word = Regex("""[\p{L}]+""")
    private val ending = Regex("""(?:ами|ями|ого|ему|ому|ыми|ими|ый|ий|ой|ая|яя|ое|ее|ые|ие|ов|ев|ам|ям|ах|ях|ом|ем|а|я|ы|и|у|ю|е)$""")

    /** Returns only an ASK; the caller retains the unresolved declaration and owns persistence. */
    fun clarify(state: CampaignSessionV2, line: HeroLine): Narration? {
        if (line.kind != MoveKind.FREE) return null
        val roles = state.residents.roles?.current ?: return null
        val words = SceneResidents.normalizeName(line.words)
        if (words.any { it in "«»“”\"" }) return null
        val world = state.base.story.world
        if (state.residents.mentioned(world, words).isNotEmpty()) return null
        val occupation = occupation(words) ?: return null
        val people = state.residents.available().filter { key ->
            roles[key]?.let { role -> word.findAll(role).any { stem(it.value) == occupation } } == true
        }.map { state.residents.person(it, world) }.distinct()
        if (people.isEmpty()) return null
        val names = people.joinToString(", ")
        val question = if (state.base.story.group.worldTerms?.locale == "EN") {
            "Who do you mean: $names? Please name the resident."
        } else {
            "К кому вы обращаетесь: $names? Назовите жителя по имени."
        }
        return Narration(NarrationKind.ASK, question, "")
    }

    private fun occupation(words: String): String? {
        val address = request.find(words) ?: return null
        // An inflected personal name immediately after the occupation is outside this guard.
        val nextWord = word.find(words, address.range.last + 1)?.value
        if (nextWord?.firstOrNull()?.isUpperCase() == true) return null
        val occupation = stem(address.groupValues[1])
        if (occupation.length < 4) return null
        return occupation
    }

    private fun stem(value: String): String {
        val lower = value.lowercase().replace('ё', 'е')
        if (lower.none { it in 'а'..'я' }) return lower.removeSuffix("s")
        val base = lower.replace(ending, "")
        // Common masculine/feminine role forms supply the same question candidates, never a target.
        return if (base.endsWith("ниц")) base.removeSuffix("ниц") + "ник" else base
    }
}
