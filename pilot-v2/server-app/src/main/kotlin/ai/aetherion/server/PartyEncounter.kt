package ai.aetherion.server

internal fun CampaignSessionV2.withParty(result: PartyResult): CampaignSessionV2 {
    val participants = result.actors.keys
    val observed = result.residents.mapValues { (key, health) ->
        val previous = residents.memories[key]?.fought.orEmpty()
        val outcome = if (health.hp == 0) EncounterResult.NPC_DOWN else result.outcome ?: EncounterResult.ACTIVE
        ResidentMemory(health, outcome, previous + participants)
    }
    // A declined invitation must never leave its owner in control of the GM step.
    val holder = result.holder(base.active)
    val transferred = base.transferTo(holder).hidePendingBardic(result)
    val lastDecision = result.journal.decisions.lastOrNull()?.key
    val lastAttempt = parleys?.attempts?.lastOrNull()?.position
    val after = result.outcome?.let { transferred.concludeParty(it, lastDecision, lastAttempt) } ?: transferred
    return copy(
        base = after,
        activity = null,
        rally = null,
        battle = null,
        party = result.journal,
        replayGear = null,
        growth = growth?.afterEncounterChange(),
        aftercare = null,
        actors = actors + result.afterRageTurns(actors),
        bardicDice = if (result.outcome != null) result.frame.bardicDice else bardicDice,
        minute = result.completedMinute(minute),
        residents = residents.copy(memories = residents.memories + observed, pending = null),
    )
}

private fun PartyResult.holder(active: String): String {
    if (outcome == null && !npc) return frame.next.raw
    if (active in actors) return active
    return journal.challenge.heroes.first().initial.hero
}

private fun CampaignSessionV1.hidePendingBardic(result: PartyResult): CampaignSessionV1 =
    if (result.frame.pendingBardic != null) copy(answer = null, lastRoll = null) else this

private fun PartyResult.completedMinute(current: Long): Long {
    if (outcome == null || journal.startSeconds == null) return current
    val end = Math.addExact(frame.bardicSeconds(), 6L)
    return maxOf(current, Math.addExact(end, 59L) / 60L)
}

private fun CampaignSessionV1.concludeParty(result: EncounterResult, decision: String?, lastAttempt: Int?): CampaignSessionV1 {
    val summary = when (result) {
        EncounterResult.HERO_DEAD -> "Все участники со стороны героев погибли."
        EncounterResult.HERO_STABLE -> "Оставшиеся в живых герои без сознания, их состояние стабильно."
        EncounterResult.NPC_DOWN -> "Все противники повержены."
        EncounterResult.TRUCE -> if (decision ==
            "RATIFY"
        ) {
            "Все участники согласились прекратить бой."
        } else {
            "Последний противник прекратил бой."
        }
        EncounterResult.ACTIVE -> error("Unfinished encounter")
    }
    val opening = story.history.last()
    val reply = if (lastAttempt == story.history.lastIndex) opening.gm.reply else "Бой завершён."
    val end = Narration(NarrationKind.SCENE, reply, opening.gm.development + " " + summary)
    return copy(story = story.copy(history = story.history.dropLast(1) + Exchange(opening.hero, end)), answer = end)
}

internal fun CampaignSessionV2.groupEncounter(engine: CampaignBattle): PartyResult? {
    val log = party ?: return null
    val result = engine.group.resume(replayContext(), log)
    tacticalPlan?.validate(result, base.revision)
    result.residents.forEach { (key, unit) ->
        val memory = residents.memories.getValue(key)
        require(memory.health == afterTreatment(key, unit, result.outcome != null) && memory.fought.containsAll(result.actors.keys))
    }
    if (result.outcome == null) {
        require(replayGear == null && pack?.offer == null)
        require(result.actors.all { (seat, actor) -> actors[seat] == actor })
        require(base.active in result.actors && (result.npc || result.frame.next.raw == (parleys?.pending?.line?.seat ?: base.active)))
        checkActiveParty()
    }
    return result
}

internal fun CampaignSessionV2.validateRally() {
    val call = rally ?: return
    require(base.phase in setOf(CampaignPhase.PLAY, CampaignPhase.HANDOFF) && base.active == call.waiting.first())
    require(base.pending == null && rest == null && activity == null)
    require(call.waiting.all { (actors[it]?.currentHp ?: 0) > 0 })
    require(call.challenge.heroes.all { it.initial == actors[it.initial.hero] && it.speed in setOf(30, 35) })
    call.challenge.heroes.forEach { requireSpeciesSpeed(it.initial.hero, it.speed) }
    require(call.challenge.opponents.all { it in residents.available() && !residents.ambiguous(base.story.world, it) })
}

private fun CampaignSessionV2.checkActiveParty() {
    require(rest == null && rally == null && base.pending == null && base.phase in setOf(CampaignPhase.PLAY, CampaignPhase.HANDOFF))
}
