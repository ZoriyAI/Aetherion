package ai.aetherion.server

internal class DuelSelection(residents: SceneResidents, world: Setting, private val words: String) {
    private val excluded = residents.excluded(world, words)
    private val ambiguous = residents.keys().filter { residents.ambiguous(world, it) }
    private val named = residents.mentioned(world, words).filterNot { it in excluded }

    fun canOffer(key: ResidentKey) = key !in excluded && key !in ambiguous && (named.isEmpty() || key in named)

    // Excluding a person never authorizes a different opponent. Require an explicit alternative.
    fun matches(key: ResidentKey): Boolean {
        if (!canOffer(key)) return false
        if (SceneResidents.hasExclusion(words) && excluded.isEmpty()) return false
        return if (excluded.isNotEmpty()) named.singleOrNull() == key else named.size <= 1
    }
}
