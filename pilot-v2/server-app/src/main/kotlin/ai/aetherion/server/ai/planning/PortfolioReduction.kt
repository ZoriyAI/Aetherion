package ai.aetherion.server

/**
 * Bounds the search after filtering by eligibility. An extra identity in the same family and topic
 * can always be replaced by an earlier unused one, once at least as many as the applicable cap
 * have been seen. If an identity crosses families, use the whole portfolio cap instead.
 * A limit on arbitrary input prefixes would lose late topics.
 */
internal fun <T> reducePortfolio(
    candidates: List<T>,
    limit: Int,
    familyLimit: Int,
    family: (T) -> String,
    topic: (T) -> String,
    identity: (T) -> String,
): List<T> {
    if (candidates.size <= PortfolioProblem.MAX_ROWS) return candidates
    val ownership = mutableMapOf<String, String>()
    val shared = candidates.any {
        val group = family(it)
        ownership.getOrPut(identity(it)) { group } != group
    }
    val cap = if (shared) limit else minOf(limit, familyLimit)
    val admitted = mutableMapOf<Pair<String, String>, MutableSet<String>>()
    return candidates.filter {
        val seen = admitted.getOrPut(family(it) to topic(it)) { mutableSetOf() }
        seen.size < cap && seen.add(identity(it))
    }
}
