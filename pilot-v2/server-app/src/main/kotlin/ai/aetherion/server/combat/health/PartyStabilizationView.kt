package ai.aetherion.server

/**
 * ADR-0161 exposes only the latest committed Help check against a party hero. The check result,
 * target and DC come from the shared rules engine; replay reconstructs this projection without new saved fields.
 * The result remains visible when this stabilization concludes a fight with no surviving enemy.
 */
internal fun PartyResult.stabilizationView(): Map<String, Any> {
    val decision = journal.decisions.lastOrNull() ?: return emptyMap()
    if (decision.key.substringBefore(':') != "HELP_STABILIZE") return emptyMap()
    val target = decision.key.substringAfter(':')
    require(target in actors)
    val test = requireNotNull(frame.state.test)
    require(test.trigger.source.raw == decision.owner && test.trigger.target.raw == target)
    return mapOf(
        "stabilization" to mapOf(
            "target" to target,
            "dc" to requireNotNull(test.targetNumber),
            "total" to requireNotNull(test.total),
            "success" to test.success,
        ),
    )
}
