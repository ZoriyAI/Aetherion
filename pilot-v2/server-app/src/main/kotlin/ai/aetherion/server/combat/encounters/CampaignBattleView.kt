package ai.aetherion.server

import ai.aetherion.domain.Feet
import ai.aetherion.rules.Condition
import ai.aetherion.rules.canAttack
import ai.aetherion.rules.canPayGridStep
import ai.aetherion.rules.canTakeNonMagicAction

/** An allowlist projection: never serialize the frame, private opponent profile or journal. */
internal class CampaignBattleView(private val sheet: CharacterSheet, private val profile: CampaignBattleProfile, private val speed: Int) {
    fun outcome(frame: CampaignBattleFrame): String? {
        val hero = frame.state.fighters.getValue(sheet.hero)
        return when {
            hero.death.dead -> "HERO_DEAD"
            hero.death.stable -> "HERO_STABLE"
            frame.state.fighters.getValue(profile.npc).actor.hp.value == 0 -> "NPC_DOWN"
            frame.truce -> "TRUCE"
            else -> null
        }
    }

    fun ended(frame: CampaignBattleFrame) = outcome(frame) != null

    fun legal(frame: CampaignBattleFrame): List<String> {
        if (ended(frame)) return emptyList()
        if (frame.rebuke != null) return rebukeOrders
        if (frame.pendingSneak != null) return sneakOrders
        if (frame.state.window != null) return reactions(frame)
        if (frame.state.awaitingConcentration != null) return listOf(BattleOrder.CONCENTRATION_SAVE.name)
        if (frame.deathSaveDue) return listOf(BattleOrder.DEATH_SAVE.name)
        return ordinary(frame).map { it.key } + frame.fontOrders(sheet)
    }

    private fun reactions(frame: CampaignBattleFrame) = buildList {
        add(BattleOrder.ACCEPT.name)
        add(BattleOrder.DECLINE.name)
        if (frame.next == sheet.hero) addAll(profile.martialReactions(sheet).map { it.name })
        if (frame.next == sheet.hero && profile.armed(sheet)) {
            add(BattleOrder.ACCEPT_WEAPON.name)
            if (profile.versatile(sheet)) add(BattleOrder.ACCEPT_WEAPON_2H.name)
        }
    }

    private fun ordinary(frame: CampaignBattleFrame): List<BattleOrder> = buildList {
        addAll(actions(frame))
        addAll(movement(frame))
        if (frame.order.current == profile.npc && frame.state.fighters.getValue(sheet.hero).actor.hp.value > 0) add(BattleOrder.TRUCE)
        add(BattleOrder.END_TURN)
    }

    /** A remaining attack offers attack keys even after the unrestricted action has been spent. */
    private fun actions(frame: CampaignBattleFrame): List<BattleOrder> = buildList {
        if (frame.order.current == sheet.hero && frame.canReachForStrike(sheet.hero, profile.npc)) {
            addAll(frame.monkAttacks(sheet, profile).keys)
        }
        frame.rageOrder(sheet)?.let { add(it) }
        if (frame.canSecondWind(sheet)) add(BattleOrder.SECOND_WIND)
        if (frame.canSurge(sheet)) add(BattleOrder.ACTION_SURGE)
        addAll(frame.bonusMovementOrders(sheet, baseSpeed(frame)))
        if (frame.state.canAttack(frame.order.current)) addAll(attacks(frame))
        if (frame.state.canTakeNonMagicAction(frame.order.current)) {
            add(BattleOrder.DISENGAGE)
            addAll(frame.defensiveOrders(baseSpeed(frame)))
            if (profile.cure.available(sheet, frame)) add(BattleOrder.CURE_SELF)
        }
    }

    private fun attacks(frame: CampaignBattleFrame): List<BattleOrder> = buildList {
        val unit = frame.state.fighters.getValue(frame.order.current)
        val target = if (frame.order.current == sheet.hero) profile.npc else sheet.hero
        if (adjacent(frame) && unit.instancesOf(Condition.CHARMED).none { it.source == target }) {
            add(BattleOrder.STRIKE)
            if (frame.order.current == sheet.hero && profile.armed(sheet)) {
                add(BattleOrder.WEAPON)
                if (profile.versatile(sheet)) add(BattleOrder.WEAPON_2H)
            }
            if (frame.canOfferReckless(sheet)) addAll(map { BattleOrder.valueOf(RECKLESS_PREFIX + it.name) })
        }
    }

    /** Legacy and grid menus use the execution geometry; optional grid directions belong only to the hero. */
    private fun movement(frame: CampaignBattleFrame): List<BattleOrder> = buildList {
        val actor = frame.order.current
        val unit = frame.state.fighters.getValue(actor)
        if (unit.canPayGridStep(false)) {
            val other = if (actor == sheet.hero) profile.npc else sheet.hero
            if (partyMovementDestination(frame, BattleOrder.APPROACH, other) != null) add(BattleOrder.APPROACH)
            if (partyMovementDestination(frame, BattleOrder.RETREAT, other) != null) add(BattleOrder.RETREAT)
            if (actor == sheet.hero) addAll(frame.gridDestinations().keys.map(BattleOrder::fromKey))
        }
        if (canStand(frame)) add(BattleOrder.STAND)
    }

    fun baseSpeed(frame: CampaignBattleFrame): Double =
        (if (frame.order.current == sheet.hero) CampaignBattleArmor.speed(sheet, speed) else profile.npcSpeed).toDouble()

    fun standCost(frame: CampaignBattleFrame): Double = frame.standingCost(baseSpeed(frame))

    private fun canStand(frame: CampaignBattleFrame): Boolean = frame.canStand(baseSpeed(frame))

    private fun adjacent(frame: CampaignBattleFrame) = frame.state.metric.within(
        frame.state.fighters.getValue(sheet.hero).point,
        frame.state.fighters.getValue(profile.npc).point,
        Feet(5),
    )

    /** Integer feet are for display only. */
    private fun distance(frame: CampaignBattleFrame) = frame.state.metric.feet(
        frame.state.fighters.getValue(sheet.hero).point,
        frame.state.fighters.getValue(profile.npc).point,
    ).toInt()

    /** Build the internal result and its allowlisted public view from exactly the same resolved frame. */
    fun result(journal: BattleJournal, frame: CampaignBattleFrame, faces: List<ThrownFace>): BattleOutcome = BattleOutcome(
        journal,
        journal.initial.afterCombatStep(frame),
        CampaignResident(journal.opponent.instance, frame.state.fighters.getValue(profile.npc).actor.hp.value, profile.maximumHp),
        frame.next.raw,
        frame.reacting,
        ended(frame),
        view(frame, faces),
        frame,
    )

    fun view(frame: CampaignBattleFrame, faces: List<ThrownFace>): Map<String, Any?> {
        val choices = legal(frame)
        return mapOf(
            "next" to frame.next.raw, "reaction" to frame.reacting, "ended" to ended(frame),
            "round" to frame.order.round, "distance" to distance(frame), "canAct" to (BattleOrder.DISENGAGE.name in choices),
            "canMove" to
                (BattleOrder.RETREAT.name in choices || BattleOrder.APPROACH.name in choices || choices.any { it in gridOrderKeys }),
            "hit" to frame.hit, "damage" to frame.damage,
            "dice" to faces.map {
                it.result
            },
            "legal" to choices, "outcome" to outcome(frame),
        ) + (sheet.held?.let { mapOf("weapon" to it.id) } ?: emptyMap()) +
            (frame.healed?.let { mapOf("healed" to it) } ?: emptyMap()) +
            frame.defenseView(choices, ended(frame), frame.order.current == sheet.hero) + frame.surgeView(choices) + frame.rebukeView() +
            frame.recklessView(sheet.hero.raw, ended(frame)) + frame.firstHitView() +
            frame.gridStepView(choices, frame.duelMeleeOptions(sheet, profile)) { "npc" }
    }
}
