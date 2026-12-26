package ai.aetherion.server

import ai.aetherion.rules.HeroArmorTable

internal enum class ActivityKind { SHORT, LONG, DUEL, BUY }

@JvmRecord
internal data class RestWindow(val face: Int?, val healed: Int) {
    init {
        require(healed >= 0 && (face == null && healed == 0 || face != null && face in 1..12))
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
) {
    init {
        require(actors.keys.containsAll(prepared) && actors.keys.containsAll(spells.keys))
        require(minute >= 0 && actors.keys == base.sheets.keys)
        actors.forEach { (seat, actor) ->
            require(actor.hero == seat)
            require((actor.lastLongRest ?: 0) <= minute)
        }
        require(activity == null || (base.pending?.kind == MoveKind.FREE && base.plan == null && base.active in actors))
        require((activity == ActivityKind.DUEL) == (residents.pending != null))
        require((activity == ActivityKind.BUY) == (market?.quote != null))
        require(rest == null || base.phase == CampaignPhase.PLAY && base.pending == null && base.active in actors)
        require(rest?.face == null || actor().availableHitDice.isEmpty())
    }

    fun actor() = actors.getValue(base.active)

    fun sheet(table: HeroArmorTable, seat: String = base.active) = base.sheets.getValue(seat).build(
        base.story.group.heroes.single { it.seat == seat },
        table,
        equipped[seat],
        seat in prepared,
        training[seat].orEmpty().toSet(),
        spells[seat].orEmpty().map { id -> CampaignSpell.entries.single { it.id == id } }.toSet(),
    )

    fun validate(engine: CampaignBattle) {
        residents.validate(base, engine.residentMaximum)
        spells.forEach { (seat, choices) -> checkChoices(choices, seat, engine) }
        prepared.forEach { require(engine.canPrepareCure(sheet(engine.armorTable, it).basis)) }
        require(battle == null || party == null)
        require((battle == null && party == null) == residents.memories.isEmpty())
        validateRally()
        require(tacticalPlan == null || party != null)
        require(equipped.all { (seat, item) -> seat == item.owner })
        validatePack(engine)
        market?.validate(this, engine.weapons)
        validateTraining(engine)
        validateReplayGear(engine)
        actors.forEach { (seat, actor) -> actor.toCombatant(sheet(engine.armorTable, seat)) }
    }

    fun encounter(engine: CampaignBattle): BattleOutcome? = battle?.let {
        val result = engine.resume(replayContext().sheet(engine.armorTable, it.initial.hero), it)
        val memory = requireNotNull(residents.memories[it.opponent])
        require(result.resident == memory.health && it.initial.hero in memory.fought)
        if (!result.ended) {
            require(replayGear == null && pack?.offer == null)
            require(result.actor == actor() && base.phase == CampaignPhase.PLAY && rest == null && base.pending == null)
        }
        result
    }

    private fun tableView(table: HeroArmorTable): Map<String, Any?> {
        val view = base.publicView(table)
        if (base.phase != CampaignPhase.PLAY && base.phase != CampaignPhase.DRAFT) return view
        return view + ("people" to residents.publicPeople(base.story.world))
    }

    fun publicView(engine: CampaignBattle): Map<String, Any?> {
        val view = tableView(engine.armorTable)
        if (base.phase != CampaignPhase.PLAY) return view
        val runtime = actors[base.active]
        val hero = base.story.group.heroes.single { it.seat == base.active }

        val extra = rally?.let { call ->
            val names = call.challenge.opponents.map { residents.person(it, base.story.world) }
            mapOf("rally" to mapOf("starter" to call.challenge.heroes.first().initial.hero, "opponents" to names))
        }.orEmpty()
        val fight = battleView(engine)
        return view + extra + moneyView(hero.basis) + mapOf(
            "pack" to packView(engine, fight?.get("ended") == false),
            "training" to trainingView(engine.weapons, hero.basis),
            "runtime" to runtime?.view(),
            "spellOptions" to if (runtime == null) engine.casting.options(hero.basis).map { it.id } else emptyList(),
            "selectedSpells" to spells[base.active].orEmpty(),
            "canPrepareCure" to (runtime == null && engine.canPrepareCure(hero.basis)),
            "preparedCureWounds" to (base.active in prepared),
            "weaponOptions" to engine.weapons.options().filter { runtime == null || it["id"] == equipped[base.active]?.id },
            "equippedWeapon" to equipped[base.active]?.view(),
            "activity" to activity?.let { activityView(it) },
            "rest" to rest?.let {
                mapOf("canSpend" to actor().availableHitDice.isNotEmpty(), "face" to it.face, "healed" to it.healed)
            },
            "battle" to fight,
            "minute" to minute,
        )
    }

    private fun battleView(engine: CampaignBattle): Map<String, Any?>? {
        if (rally != null) return null
        val shared = groupEncounter(engine)
        if (shared != null) return shared.takeIf { base.active in it.actors }?.view(this)
        val duel = encounter(engine)?.takeIf { it.actor.hero == base.active } ?: return null
        return duel.view + ("person" to residents.person(duel.journal.opponent, base.story.world))
    }

    private fun activityView(kind: ActivityKind): Map<String, Any?> {
        if (kind == ActivityKind.BUY) return requireNotNull(market?.quote).view(this)
        val name = residents.pending?.let { residents.person(it, base.story.world) }
        val group = if (kind == ActivityKind.DUEL) PartyInvitation(this).fields() else emptyMap()
        return mapOf("kind" to kind, "person" to name) + group
    }

    fun record(line: HeroLine, reply: String, result: String): CampaignSessionV1 {
        val scene = Narration(NarrationKind.SCENE, reply, result)
        val history = base.story.history + Exchange(line, scene)
        return base.copy(story = base.story.copy(history = history), pending = null, lastRoll = null, answer = scene)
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
