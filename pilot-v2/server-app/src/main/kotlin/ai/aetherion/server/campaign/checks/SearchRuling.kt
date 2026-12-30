package ai.aetherion.server

import ai.aetherion.ai.IntentResult
import ai.aetherion.ai.IntentVerb
import ai.aetherion.ai.Proposal
import ai.aetherion.ai.SpeechSource
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.FactKey
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.HeroSkills
import ai.aetherion.rules.RequiredSense
import ai.aetherion.rules.Skill

/** Trusted ruling for one proposed search. Neither fact is visible to the model or the other seats. */
internal data class SearchRuling(
    val speech: SpeechSource,
    val scope: EntityId,
    val target: EntityId,
    val method: String,
    val sense: RequiredSense,
    val dc: DifficultyClass,
    val found: FactKey,
    val missed: FactKey,
) {
    init {
        require(method.isNotBlank() && found != missed)
    }

    fun checkProposal(review: IntentResult) {
        require(review is IntentResult.Review && review.source == speech)
        require(review.proposal == Proposal.AwaitConfirmation(IntentVerb.SEARCH, null, target.raw, method))
    }

    fun roll(engine: CombatEngine, skills: HeroSkills, state: CombatState) = requireNotNull(
        skills.attempt(engine, state, speech.turn, Skill.PERCEPTION, dc, sense = sense).test,
    )

    fun outcome(fact: FactKey) = ReviewedOutcome(
        turn = speech.turn.raw,
        actor = speech.seat.raw,
        goal = "search:" + target.raw,
        words = speech.words,
        scope = scope.raw,
        source = target.raw,
        fact = fact.raw,
        witnesses = setOf(speech.seat.raw),
        promise = null,
    )
}
