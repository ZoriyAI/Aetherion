package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.TurnId

/** Detect a copied veto at admission. Similarity never grants permission or resolves a rule. */
internal fun TableDraft.checkExclusions() {
    val excluded = ideas.filter { it.key in rejected }.map { wordingKey(it.wording) }.toSet()
    require(ideas.none { it.key !in rejected && wordingKey(it.wording) in excluded }) {
        "Conflicting table decisions require clarification"
    }
}

private fun wordingKey(words: String): String = words.trim().split(Regex("[\\s\\p{Z}]+")).joinToString(" ").lowercase()

/** Variants are proposed from already accepted roots, not arbitrary AI-supplied authorizations. */
internal fun TableDraft.deriveOpening(idea: WorldIdea, roots: Set<FactKey>): TableDraft {
    checkExclusions()
    val allowed = ideas.map { it.key }.toSet() - rejected
    require(roots.isNotEmpty() && roots.all { it.raw in allowed })
    return copy(ideas = ideas + idea, opening = opening + idea.key).also { it.checkExclusions() }
}

internal enum class SpeechKind { QUESTION, DISCUSSION, DECLARATION }

internal data class Statement(val seat: ActorId, val turn: TurnId, val kind: SpeechKind, val words: String) {
    init {
        require(words.isNotBlank())
    }
}

internal data class KnownEvent(val turn: TurnId, val fact: FactKey)
internal data class Recall(val episodes: List<KnownEvent>, val ownPromises: List<String>)

/** Caller binds the speaker to a seat. Only an adjudicated declaration may change the record. */
internal fun SituationTrial.exchange(
    id: ai.aetherion.domain.CampaignId,
    statement: Statement,
    version: Long,
    adjudicated: ReviewedOutcome? = null,
): Recall {
    val state = read(id)
    require(state.draft.heroes.any { it.seat == statement.seat.raw })
    if (adjudicated == null) {
        require(state.version == version)
        return state.recall(statement.seat)
    }
    require(statement.kind == SpeechKind.DECLARATION)
    require(statement.turn.raw == adjudicated.turn && statement.words == adjudicated.words)
    commit(id, statement.seat, version, adjudicated)
    return read(id).recall(statement.seat)
}
