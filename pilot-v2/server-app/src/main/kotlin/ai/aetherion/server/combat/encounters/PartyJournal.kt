package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.MeleeOption

/** Only trusted snapshots and exact die faces cross the private replay boundary. */
@JvmRecord
internal data class PartyHero(val initial: ActorRuntimeState, val speed: Int) {
    init {
        require(initial.currentHp > 0 && speed in setOf(30, 35, 40, 45))
    }
}

@JvmRecord
internal data class PartyChallenge(val heroes: List<PartyHero>, val opponents: List<ResidentKey>) {
    init {
        require(heroes.size in 1..4 && heroes.map { it.initial.hero }.distinct().size == heroes.size)
        require(opponents.size in 1..3 && opponents.distinct().size == opponents.size)
    }
}

@JvmRecord
internal data class PartyRally(val challenge: PartyChallenge, val waiting: List<String>) {
    init {
        require(waiting.isNotEmpty() && waiting.distinct() == waiting)
        require(challenge.heroes.none { it.initial.hero in waiting })
    }
}

@JvmRecord
internal data class PartyDecision(
    val owner: String,
    val key: String,
    val rolls: List<ThrownFace>,
    val influence: InfluenceTerms? = null,
    val sneakOffer: Boolean? = null,
    val hands: HandsChoice? = null,
)

/** Private party replay stores independent ADR-0148 and ADR-0150 policy boundaries without rewriting prior rolls. */
@JvmRecord
internal data class PartyJournal(
    val challenge: PartyChallenge,
    val initialHp: Map<ResidentKey, Int>,
    val initiative: List<ThrownFace>,
    val decisions: List<PartyDecision>,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val initialBardic: Map<String, StoredBardicDie>? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val startSeconds: Long? = null,
    /** Zero-based first order with the revised damage rules. Absent on previously committed journals. */
    val revisedDamageFrom: Int? = null,
    /** Zero-based first decision admitting new first-hit declarations; absent throughout historical prefixes. */
    val firstHitFrom: Int? = null,
) {
    init {
        require(initialHp.keys == challenge.opponents.toSet() && initialHp.values.all { it > 0 })
        require(initiative.isNotEmpty())
        require(revisedDamageFrom == null || revisedDamageFrom in decisions.indices)
        require(firstHitFrom == null || firstHitFrom in decisions.indices)
        require(firstHitFrom == null || revisedDamageFrom != null && firstHitFrom >= revisedDamageFrom)
    }

    /** Read older rolls exactly, even when an earned class feature would request another die today. */
    fun rulesFor(index: Int): BattleResolutionRules {
        require(index in decisions.indices)
        return when {
            revisedDamageFrom == null || index < revisedDamageFrom -> BattleResolutionRules.PREVIOUS
            firstHitFrom == null || index < firstHitFrom -> BattleResolutionRules.POTENT
            else -> BattleResolutionRules.CURRENT
        }
    }

    /** The first new action on an older table fixes the boundary permanently without editing the prefix. */
    fun append(step: PartyDecision): PartyJournal = copy(
        decisions = decisions + step,
        revisedDamageFrom = revisedDamageFrom ?: decisions.size,
        firstHitFrom = firstHitFrom ?: decisions.size,
    )
}

internal data class PartyResult(
    val journal: PartyJournal,
    val actors: Map<String, ActorRuntimeState>,
    val residents: Map<ResidentKey, CampaignResident>,
    val frame: CampaignBattleFrame,
    val legal: List<String>,
    val outcome: EncounterResult?,
    val turnFrames: List<CampaignBattleFrame> = listOf(frame),
    /** Ephemeral options from PartyField share passage admission; the journal remains the replay authority. */
    val stepOptions: List<MeleeOption> = emptyList(),
) {
    val npc get() = frame.next.raw !in actors
    val reaction get() = frame.reacting

    private fun members(names: Map<String, String>): List<Map<String, Any>> = frame.order.entries.map {
        val unit = frame.state.fighters.getValue(it.actor)
        mapOf(
            "id" to it.actor.raw,
            "name" to names.getValue(it.actor.raw),
            "x" to unit.point.x.toInt(),
            "y" to unit.point.y.toInt(),
            "down" to (unit.actor.hp.value == 0),
            "prone" to (ai.aetherion.rules.Condition.PRONE in unit.conditions),
        ) + if (it.actor.raw in actors && unit.actor.hp.value == 0 && unit.death.stable) mapOf("stable" to true) else emptyMap()
    }

    fun view(game: CampaignSessionV2): Map<String, Any?> {
        val names = game.base.story.group.heroes.associate { it.seat to it.character } +
            residents.keys.associate { it.instance to game.residents.person(it, game.base.story.world) }
        val faces = journal.decisions.lastOrNull()?.rolls ?: journal.initiative
        val focus = frame.state.fighters.getValue(frame.next)
        val others = frame.state.fighters.filterKeys { (it.raw in actors) == npc }.values
        val nearest = others.filter { it.actor.hp.value > 0 }.ifEmpty { others }
            .minOf { frame.state.metric.feet(focus.point, it.point) }.toInt()
        val effects = frame.state.timedMasteries.effects.map {
            mapOf("source" to it.source.raw, "target" to it.target.raw, "mastery" to it.mastery.name)
        }
        return mapOf(
            "next" to if (npc) "npc" else frame.next.raw, "acting" to frame.next.raw, "members" to members(names),
            "person" to names.getValue(journal.challenge.opponents.first().instance), "reaction" to reaction, "ended" to (outcome != null),
            "round" to frame.order.round, "distance" to nearest, "canAct" to ("DISENGAGE" in legal),
            "canMove" to legal.any { it in partyGridKeys || it.startsWith("APPROACH:") || it.startsWith("RETREAT:") },
            "hit" to frame.hit, "damage" to frame.damage, "dice" to faces.map { it.result },
            "effects" to effects, "legal" to legal.filterNot(::bardicInternal), "outcome" to outcome?.name, "healed" to frame.healed,
            "attackHelp" to frame.state.attackHelp.map { mapOf("helper" to it.helper.raw, "target" to it.target.raw) },
        ) + frame.gridStepView(legal, stepOptions) { it.raw } + crossingView() + stabilizationView() + spellResult() +
            frame.defenseView(legal, outcome != null, frame.order.current.raw in actors) + frame.surgeView(legal) +
            frame.sneakView { names.getValue(it.raw) } + frame.rebukeView() + frame.recklessView(game.base.active, outcome != null) +
            beamView() + riderView() + frame.firstHitView() + if (frame.potentCantrip) mapOf("potentCantrip" to true) else emptyMap()
    }

    /** Public active effects are derived from replay; no durations or mutable spell state are accepted from clients. */
    private fun riderView(): Map<String, Any> {
        if (outcome != null || frame.state.spellRiders.isEmpty()) return emptyMap()
        val visible = frame.state.spellRiders.map { active ->
            val spell = CampaignSpell.entries.single { (it.resolution as? SpellAttack)?.rider == active.rider }
            mapOf("source" to active.source.raw, "target" to active.target.raw, "spell" to spell.id)
        }
        return mapOf("spellRiders" to visible)
    }

    /** Reveals only the acting caster's already-paid continuation when the next beam can actually be selected. */
    private fun beamView(): Map<String, Int> = frame.pendingBeams?.takeIf { "END_ELDRITCH_BLAST" in legal }
        ?.let { mapOf("spellBeamsRemaining" to it.remaining) }.orEmpty()

    /** Projects the actual selected save profile; names and order aliases never determine the save ability. */
    private fun spellResult(): Map<String, Any> {
        val key = journal.decisions.lastOrNull()?.key ?: return emptyMap()
        val resolution = CampaignSpell.byOrder(key.substringBefore(':'))?.resolution as? SaveForNone ?: return emptyMap()
        val save = requireNotNull(frame.spellSave)
        require(save.trigger.target.raw == key.substringAfter(':'))
        val result = mapOf(
            "target" to save.trigger.target.raw,
            "ability" to resolution.ability.name,
            "dc" to requireNotNull(save.targetNumber),
            "success" to save.success,
            "automaticFailure" to save.automaticFailure,
        )
        return mapOf("spellSave" to result)
    }
}

internal fun PartyChallenge.sheets(game: CampaignSessionV2, engine: CampaignBattle) =
    heroes.associate { ActorId(it.initial.hero) to game.sheet(engine.armorTable, it.initial.hero) }
