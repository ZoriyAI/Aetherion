package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.helpAttack
import ai.aetherion.rules.spendNonMagicAction

/** ADR-0048/0154: trusted targets and sides wrap the rules engine, which owns attack and Help costs. */
internal class PartyBattleActions(
    private val sheets: Map<ActorId, CharacterSheet>,
    private val speeds: Map<ActorId, Int>,
    private val profile: CampaignBattleProfile,
    private val combat: CombatEngine,
) {
    private val choices = PartyBattleActionsLegality(sheets, speeds, profile)

    fun legal(frame: CampaignBattleFrame): List<String> = choices.legal(frame)

    /** Resolves order identity at the boundary, then dispatches the selected spell by its effect family. */
    fun apply(frame: CampaignBattleFrame, key: String): CampaignBattleFrame {
        require(key in legal(frame))
        if (key.isFontOrder()) return frame.recoverBattleFont(sheets.getValue(frame.order.current), key)
        val ready = frame.copy(hit = null, damage = null, healed = null, spellSave = null, missileHits = emptyList())
        return dispatch(ready, key)
    }

    private fun dispatch(ready: CampaignBattleFrame, key: String): CampaignBattleFrame {
        val parts = key.split(':', limit = 3)
        val circle = parts.getOrNull(1)?.toIntOrNull()
        val spell = CampaignSpell.byOrder(parts[0])
        if (circle != null && (parts[0] == "CURE" || spell?.resolution is Healing)) {
            val sheet = sheets.getValue(ready.order.current)
            val target = ActorId(parts[2])
            return if (parts[0] == "CURE") {
                profile.cure.perform(sheet, ready, combat, target, circle)
            } else {
                profile.casting.perform(
                    requireNotNull(spell),
                    sheet,
                    ready,
                    target,
                    ready.state.fighters.keys - sheets.keys,
                    combat,
                    circle,
                )
            }
        }
        if (spell?.resolution is DartVolley) {
            return profile.casting.missiles.perform(
                sheets.getValue(ready.order.current),
                ready,
                ready.state.fighters.keys - sheets.keys,
                key,
                combat,
            )
        }
        return ordinary(ready, key)
    }

    private fun ordinary(ready: CampaignBattleFrame, key: String): CampaignBattleFrame = when (key) {
        BattleOrder.RAGE.name, BattleOrder.EXTEND_RAGE.name ->
            ready.useRage(sheets.getValue(ready.order.current), BattleOrder.valueOf(key))
        BattleOrder.SECOND_WIND.name -> ready.secondWind(sheets.getValue(ready.order.current), combat)
        BattleOrder.ACTION_SURGE.name -> ready.actionSurge(sheets.getValue(ready.order.current))
        BattleOrder.DISENGAGE.name -> ready.copy(state = spendAction(ready), disengaged = ready.disengaged + ready.order.current)
        BattleOrder.STAND.name -> stand(ready)
        BattleOrder.DASH.name, BattleOrder.DODGE.name -> ready.defend(combat, BattleOrder.valueOf(key), choices.speed(ready))
        in bonusMovementOrders -> ready.bonusMove(sheets.getValue(ready.order.current), choices.speed(ready), BattleOrder.valueOf(key))
        else -> targeted(ready, key.substringBefore(':'), ActorId(key.substringAfter(':')))
    }

    private fun targeted(frame: CampaignBattleFrame, kind: String, target: ActorId): CampaignBattleFrame = when (kind) {
        "HELP_STABILIZE" -> frame.stabilize(sheets.getValue(frame.order.current), combat, target)
        "HELP_ATTACK" -> frame.copy(
            state = combat.helpAttack(
                frame.state,
                Trigger(frame.order.current, target, turn(frame)),
                frame.attackHelpSide(sheets.keys),
            ),
        )
        in monkOrderKeys -> frame.monkStrike(sheets.getValue(frame.order.current), profile, combat, target, BattleOrder.valueOf(kind))
        "CURE" -> profile.cure.perform(sheets.getValue(frame.order.current), frame, combat, target)
        in CampaignSpell.entries.map { it.name } -> profile.casting.perform(
            requireNotNull(CampaignSpell.byOrder(kind)),
            sheets.getValue(frame.order.current),
            frame,
            target,
            frame.state.fighters.keys - sheets.keys,
            combat,
        )
        else -> strike(frame, target, kind.removePrefix(RECKLESS_PREFIX), kind.startsWith(RECKLESS_PREFIX))
    }

    private fun option(actor: ActorId, weapon: Boolean, twoHands: Boolean): MeleeOption {
        val sheet = sheets[actor]
        if (sheet != null) return if (weapon) profile.weapon(sheet, twoHands) else profile.option(sheet, actor)
        return profile.option(sheets.values.first(), profile.npc).copy(reactor = actor)
    }

    /** Every target/weapon/mastery choice pays through shared Attack authority, preserving unrelated turn resources. */
    private fun strike(frame: CampaignBattleFrame, target: ActorId, kind: String, reckless: Boolean): CampaignBattleFrame {
        val base = kind.removeSuffix("_2H")
        val weapon = base != "STRIKE"
        val twoHands = kind.endsWith("_2H")
        val mastery = if (weapon && base != "WEAPON") PartyWeaponMasteryOrder.valueOf(base) else null
        val actor = frame.order.current
        val trigger = Trigger(actor, target, turn(frame))
        val choice = option(actor, weapon, twoHands).copy(sight = frame.state.lines.getValue(actor to target))
        val sheet = sheets[actor]
        val paid = sheet.attackAction().pay(frame.state, trigger, combat)
        val armored = if (sheet == null) paid else CampaignBattleArmor.apply(paid, sheet)
        val roll = choice.meleeRoll(
            reckless,
            enemy = (actor in sheets) != (target in sheets),
            firstHitEnabled = frame.resolutionRules.allowsFirstHit,
        )
        val attack = combat.apply(armored, trigger, roll)
        val sneak = if (weapon) frame.sneakCandidate(profile, sheet, sheets.keys) else null
        val strike = WeaponHit(trigger, choice, mastery)
        val rolled = frame.copy(state = attack)
        val result = rolled.offerBattleBardic(strike, weapon, sheets) ?: strike.resolve(rolled, combat, sheet, sneak)
        return if (sheet == null) result.afterHostileHit(trigger, sheets[target], profile.casting) else result
    }

    private fun spendAction(frame: CampaignBattleFrame) = combat.spendNonMagicAction(
        frame.state,
        Trigger(frame.order.current, frame.order.current, turn(frame)),
    )

    private fun stand(frame: CampaignBattleFrame): CampaignBattleFrame = frame.stand(combat, choices.speed(frame))

    private fun turn(frame: CampaignBattleFrame) = TurnId("battle-${frame.order.round}-${frame.order.index}")
}
