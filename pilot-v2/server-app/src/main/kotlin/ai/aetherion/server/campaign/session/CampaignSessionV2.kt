package ai.aetherion.server

import ai.aetherion.rules.HeroArmorTable

internal enum class ActivityKind { SHORT, LONG, DUEL, BUY, WALK, AID, HIRE, WORK }

@JvmRecord
internal data class RestWindow(
    val face: Int?,
    val healed: Int,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val long: LongRestWindow? = null,
) {
    init {
        require(healed >= 0 && (face == null && healed == 0 || face != null && face in 1..12))
        require(long == null || face == null && healed == 0)
    }
}

/** The v1 record remains the authority for fiction, sheets, receipts and whose turn it is at the phone. */
@JvmRecord
internal data class CampaignSessionV2(
    val base: CampaignSessionV1,
    val actors: Map<String, ActorRuntimeState>,
    val minute: Long,
    val activity: ActivityKind?,
    val rest: RestWindow?,
    val battle: BattleJournal?,
    val equipped: Map<String, HeldWeapon> = emptyMap(),
    val residents: SceneResidents = SceneResidents(),
    val prepared: Set<String> = emptySet(),
    val rally: PartyRally? = null,
    val party: PartyJournal? = null,
    val pack: CampaignPack? = null,
    val training: Map<String, List<String>> = emptyMap(),
    val replayGear: Map<String, HeldWeapon>? = null,
    val spells: Map<String, List<String>> = emptyMap(),
    val tacticalPlan: TacticalPlan? = null,
    val market: CampaignMarket? = null,
    val journey: CampaignJourney? = null,
    val parleys: ParleyBook? = null,
    val placeHistory: PlaceHistory? = null,
    val services: ServiceBook? = null,
    val commissions: CommissionBook? = null,
    val finale: CampaignFinale? = null,
    val growth: CampaignGrowth? = null,
    val remarks: List<PublicRemark>? = null,
    val tacticalMind: TacticalMindWindow? = null,
    val windResult: WindResult? = null,
    val mindResult: MindResult? = null,
    val parleyMind: ParleyMind? = null,
    val parleyMindRevision: Long? = null,
    val handsResult: HandsReceipt? = null,
    val aftercare: Map<ResidentKey, Int>? = null,
    val bardicDice: Map<String, StoredBardicDie> = emptyMap(),
    val bardicOffer: BardicOffer? = null,
    val bardicResult: BardicResult? = null,
    val bardicGrant: BardicGrantReceipt? = null,
    val actionTerm: String? = null,
    val rageReceipt: BattleOrder? = null,
    val pendingAddress: String? = null,
    val recovery: RecoveryClock? = null,
    val sessionContext: SessionContext? = null,
    val seatReplies: Map<String, SeatReply>? = null,
) {
    init {
        require(actors.keys.containsAll(prepared) && actors.keys.containsAll(spells.keys))
        require(rageReceipt == null || rageReceipt in setOf(BattleOrder.RAGE, BattleOrder.EXTEND_RAGE))
        require(minute >= 0 && actors.keys == base.sheets.keys)
        actors.forEach { (seat, actor) ->
            require(actor.hero == seat)
            require((actor.lastLongRest ?: 0) <= minute)
        }
        require(activity == null || (base.plan == null && base.active in actors))
        require(activity == null || activity == ActivityKind.WALK || base.pending?.kind == MoveKind.FREE)
        require((activity == ActivityKind.WALK) == (journey?.walk != null))
        require((activity == ActivityKind.AID) == (journey?.helping != null))
        require((activity == ActivityKind.DUEL) == (residents.pending != null))
        require((activity == ActivityKind.HIRE) == (services?.pending != null))
        require((activity == ActivityKind.WORK) == (commissions?.pending != null))
        require((activity == ActivityKind.BUY) == (market?.quote != null))
        require(campaignRestValid(base, actors, rest, growth?.gains.orEmpty()))
    }

    fun sheet(table: HeroArmorTable, seat: String = base.active) = base.sheets.getValue(seat).build(
        base.story.group.heroes.single { it.seat == seat },
        table,
        equipped[seat],
        seat in prepared,
        training[seat].orEmpty().toSet(),
        spells[seat].orEmpty().map { id -> CampaignSpell.entries.single { it.id == id } }.toSet(),
        growth?.gains?.get(seat),
    )

    fun validate(engine: CampaignBattle) {
        validateActionTerm()
        sessionContext?.validate(this)
        validateSeatReplies()
        recovery?.validate(this)
        validateRestReplay(engine)
        residents.validate(base, engine.residentMaximum)
        validateSpellChoices(engine)
        validateActivityState(engine)
        validateWorldState(engine)
        validateInventory(engine)
    }

    fun encounter(engine: CampaignBattle): BattleOutcome? = battle?.let {
        val result = resumeSpeciesEncounter(engine, it)
        val memory = requireNotNull(residents.memories[it.opponent])
        require(afterTreatment(it.opponent, result.resident, result.ended) == memory.health && it.initial.hero in memory.fought)
        if (!result.ended) {
            require(replayGear == null && pack?.offer == null)
            require(result.actor == actor() && base.phase == CampaignPhase.PLAY && rest == null && base.pending == null)
        }
        result
    }

    companion object {
        fun upgrade(old: CampaignSessionV1, table: HeroArmorTable): CampaignSessionV2 {
            val actors = old.sheets.mapValues { (seat, input) ->
                ActorRuntimeState.fresh(input.build(old.story.group.heroes.single { it.seat == seat }, table))
            }
            return CampaignSessionV2(
                old,
                actors,
                0,
                null,
                null,
                null,
                residents = SceneResidents(
                    previous = old.previous.map {
                        emptyList()
                    },
                ),
            )
        }
    }
}

private fun CampaignSessionV2.validateActionTerm() {
    actionTerm?.let { require(base.story.group.worldTerms?.appearances?.containsKey(it) == true) }
}

private fun CampaignSessionV2.validateRestReplay(engine: CampaignBattle) {
    rest?.long?.let { window ->
        val sheet = sheet(engine.armorTable)
        val replay = window.replay(sheet)
        require(replay.progress.now.value == minute && window.actor(sheet, replay) == actor())
    }
}

private fun CampaignSessionV2.validateSpellChoices(engine: CampaignBattle) {
    spells.forEach { (seat, choices) -> checkChoices(choices, seat, engine) }
    prepared.forEach { require(engine.canPrepareCure(sheet(engine.armorTable, it).basis)) }
}

private fun CampaignSessionV2.validateActivityState(engine: CampaignBattle) {
    require(battle == null || party == null)
    validateLocalEncounter()
    validateRemarks()
    validateWind(engine)
    if (rageReceipt != null) require(base.phase == CampaignPhase.PLAY && actor().rageClock != null)
    validateBardic(engine)
    validateHandsReceipt(engine)
    validateAftercare(engine)
    validateParleyMind(engine)
}

private fun CampaignSessionV2.validateWorldState(engine: CampaignBattle) {
    growth?.validate(this)
    finale?.validate(this, engine)
    journey?.validate(this, engine.residentMaximum)
    validateRally()
    placeHistory?.validate(this)
    services?.validate(this)
    commissions?.validate(this)
    parleys?.validate(this, engine)
}

private fun CampaignSessionV2.validateInventory(engine: CampaignBattle) {
    require(tacticalPlan == null || party != null)
    require(equipped.all { (seat, item) -> seat == item.owner })
    validatePack(engine)
    market?.validate(this, engine.weapons)
    validateTraining(engine)
    validateReplayGear(engine)
    actors.forEach { (seat, actor) -> actor.toCombatant(sheet(engine.armorTable, seat)) }
}

private fun CampaignSessionV2.validateLocalEncounter() {
    val noBattle = battle == null && party == null
    if (!noBattle) require(residents.memories.isNotEmpty())
    if (noBattle && residents.memories.isNotEmpty()) require(!journey?.paths.isNullOrEmpty())
}

internal fun CampaignSessionV2.record(line: HeroLine, reply: String, result: String): CampaignSessionV1 {
    val scene = Narration(NarrationKind.SCENE, reply, result)
    val history = base.story.history + Exchange(line, scene)
    return base.copy(story = base.story.copy(history = history), pending = null, lastRoll = null, answer = scene)
}

internal fun CampaignSessionV2.actor() = actors.getValue(base.active)

private fun campaignRestValid(
    base: CampaignSessionV1,
    actors: Map<String, ActorRuntimeState>,
    rest: RestWindow?,
    growth: Map<String, LevelGain>,
): Boolean = (rest == null || base.phase == CampaignPhase.PLAY && base.pending == null && base.active in actors) &&
    (rest?.face == null || actors.getValue(base.active).availableHitDice.size < levelFor(growth[base.active]).value)
