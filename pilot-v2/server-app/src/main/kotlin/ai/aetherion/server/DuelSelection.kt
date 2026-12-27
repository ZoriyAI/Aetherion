package ai.aetherion.server

// When a protected name is inflected or translated, a missing literal match is not consent to fight.
private val protectiveCue = Regex(
    """(?<![\p{L}\p{N}_])(?:кроме|защищ\p{L}*|защит(?:ить|и(?:шь|м|те)?|ят)|поща[дж]\p{L}*|""" +
        """except|spare[sd]?|sparing|protect(?:s|ed|ing)?)(?![\p{L}\p{N}_])""",
    RegexOption.IGNORE_CASE,
)

internal class DuelSelection(residents: SceneResidents, world: Setting, private val words: String) {
    private val excluded = residents.excluded(world, words)
    private val ambiguous = residents.keys().filter { residents.ambiguous(world, it) }
    private val named = residents.mentioned(world, words).filterNot { it in excluded }

    private val unclearProtection = excluded.isEmpty() && protectiveCue.containsMatchIn(SceneResidents.normalizeName(words))

    fun canOffer(key: ResidentKey, kind: String): Boolean {
        if (kind.startsWith("DUEL") && unclearProtection) return false
        return key !in excluded && key !in ambiguous && (named.isEmpty() || key in named)
    }

    // Excluding a person never authorizes a different opponent. Require an explicit alternative.
    fun matches(key: ResidentKey, kind: String): Boolean {
        if (!canOffer(key, kind)) return false
        if (SceneResidents.hasExclusion(words) && excluded.isEmpty()) return false
        return if (excluded.isNotEmpty()) named.singleOrNull() == key else named.size <= 1
    }
}
