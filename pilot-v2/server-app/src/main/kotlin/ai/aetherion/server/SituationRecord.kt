package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Disclosure
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.ProcessId
import ai.aetherion.domain.ProcessKind
import ai.aetherion.domain.ProcessMilestone
import ai.aetherion.domain.SituationEvidence
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.ProcessChange
import ai.aetherion.rules.ProcessPlan

/** Stable hero identity. The rules list does not itself grant preparation, spell slots or a casting action. */
internal enum class ClassBasis(val spellList: SpellClass?) {
    BARBARIAN(null),
    BARD(SpellClass.BARD),
    CLERIC(SpellClass.CLERIC),
    DRUID(SpellClass.DRUID),
    FIGHTER(null),
    MONK(null),
    PALADIN(SpellClass.PALADIN),
    RANGER(SpellClass.RANGER),
    ROGUE(null),
    SORCERER(SpellClass.SORCERER),
    WARLOCK(SpellClass.WARLOCK),
    WIZARD(SpellClass.WIZARD),
}

@JvmRecord
@com.fasterxml.jackson.databind.annotation.JsonDeserialize(using = TrialHeroReader::class)
internal data class TrialHero(
    val seat: String,
    val character: String,
    val basis: ClassBasis,
    val skin: String?,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val gender: HeroGender? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val heritage: String? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val originId: String? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val species: HeroSpecies? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val elvenLineage: ElvenLineage? = null,
) {
    init {
        ActorId(seat)
        require(character.isNotBlank() && skin?.isBlank() != true)
        require((species == HeroSpecies.ELF) == (elvenLineage != null))
        heritage?.loreLine(60)
        originId?.let { require(it.matches(Regex("origin-[1-6]"))) }
    }
}

@JvmRecord
internal data class WorldIdea(val key: String, val author: String, val wording: String) {
    init {
        FactKey(key)
        require(wording.isNotBlank())
    }
}

@JvmRecord
internal data class TableDraft(
    val leader: String,
    val premise: String,
    val ideas: List<WorldIdea>,
    val rejected: Set<String>,
    val opening: Set<String>,
    val heroes: List<TrialHero>,
) {
    init {
        val participants = heroes.map { it.seat }.toSet()
        val keys = ideas.map { it.key }.toSet()
        require(heroes.size in 1..4 && participants.size == heroes.size && leader in participants)
        require(premise.isNotBlank() && ideas.all { it.author in participants })
        require(keys.size == ideas.size && keys.containsAll(rejected))
        require(opening.isNotEmpty() && keys.containsAll(opening) && opening.intersect(rejected).isEmpty())
    }
}

@JvmRecord
internal data class MilestoneRecord(val at: Int, val key: String)

@JvmRecord
internal data class ProcessRecord(
    val key: String,
    val kind: ProcessKind,
    val scope: String,
    val source: String,
    val capacity: Int,
    val finalFact: String,
    val shifts: Map<String, Int>,
    val stops: Set<String>,
    val marks: List<MilestoneRecord>,
    val visibility: Disclosure,
    val clue: String?,
) {
    fun plan(): ProcessPlan {
        require(shifts.keys.intersect(stops).isEmpty())
        return ProcessPlan(
            ProcessId(key),
            kind,
            EntityId(scope),
            EntityId(source),
            capacity,
            FactKey(finalFact),
            buildMap {
                shifts.forEach { (fact, steps) -> put(FactKey(fact), ProcessChange.Shift(steps)) }
                stops.forEach { put(FactKey(it), ProcessChange.Stop) }
            },
            marks.map { ProcessMilestone(it.at, FactKey(it.key)) },
            visibility,
            clue?.let(::FactKey),
        )
    }
}

/** One adjudicated observation. Free speech and the goal are evidence, never executable instructions. */
@JvmRecord
internal data class ReviewedOutcome(
    val turn: String,
    val actor: String,
    val goal: String,
    val words: String,
    val scope: String,
    val source: String,
    val fact: String,
    val witnesses: Set<String>,
    val promise: String?,
) {
    init {
        require(goal.isNotBlank() && words.isNotBlank() && promise?.isBlank() != true)
        witnesses.forEach { ActorId(it) }
    }

    fun evidence() = SituationEvidence(TurnId(turn), EntityId(scope), EntityId(source), FactKey(fact))
}

@JvmRecord
internal data class TrialRecord(val draft: TableDraft, val processes: List<ProcessRecord>, val events: List<ReviewedOutcome>)
