package ai.aetherion.server

import ai.aetherion.rules.HeroArmorTable

internal enum class ActivityKind { SHORT, LONG, DUEL }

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
    val resident: CampaignResident? = null,
) {
    init {
        require(minute >= 0 && actors.keys == base.sheets.keys)
        actors.forEach { (seat, actor) ->
            require(actor.hero == seat)
            require((actor.lastLongRest ?: 0) <= minute)
        }
        require(activity == null || (base.pending?.kind == MoveKind.FREE && base.plan == null && base.active in actors))
        require(activity != ActivityKind.DUEL || canDuel())
        require(rest == null || base.phase == CampaignPhase.PLAY && base.pending == null && base.active in actors)
        require(rest?.face == null || actor().availableHitDice.isEmpty())
    }

    fun actor() = actors.getValue(base.active)

    fun sheet(table: HeroArmorTable, seat: String = base.active) =
        base.sheets.getValue(seat).build(base.story.group.heroes.single { it.seat == seat }, table, equipped[seat])

    fun validate(engine: CampaignBattle) {
        require((battle == null) == (resident == null))
        require(equipped.values.map { it.instanceId }.distinct().size == equipped.size)
        equipped.forEach { (seat, item) ->
            require(item.owner == seat && item.instanceId.removePrefix("item:") in base.receipts)
            engine.weapons.resolve(sheet(engine.armorTable, seat), item.id, item.ability)
        }
        actors.forEach { (seat, actor) -> actor.toCombatant(sheet(engine.armorTable, seat)) }
    }

    fun encounter(engine: CampaignBattle): BattleOutcome? = battle?.let {
        val result = engine.resume(sheet(engine.armorTable, it.initial.hero), it)
        require(result.resident == resident)
        if (!result.ended) {
            require(result.actor == actor() && base.phase == CampaignPhase.PLAY && rest == null && base.pending == null)
        }
        result
    }

    fun publicView(engine: CampaignBattle): Map<String, Any?> {
        val view = base.publicView(engine.armorTable)
        if (base.phase != CampaignPhase.PLAY) return view
        val runtime = actors[base.active]
        val duel = encounter(engine)?.takeIf { it.actor.hero == base.active }
        return view + mapOf(
            "runtime" to runtime?.view(),
            "weaponOptions" to engine.weapons.options().filter { runtime == null || it["id"] == equipped[base.active]?.id },
            "equippedWeapon" to equipped[base.active]?.view(),
            "activity" to activity?.let { mapOf("kind" to it) },
            "rest" to rest?.let {
                mapOf("canSpend" to actor().availableHitDice.isNotEmpty(), "face" to it.face, "healed" to it.healed)
            },
            "battle" to duel?.view,
            "minute" to minute,
        )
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
            return CampaignSessionV2(old, actors, 0, null, null, null)
        }
    }
}
