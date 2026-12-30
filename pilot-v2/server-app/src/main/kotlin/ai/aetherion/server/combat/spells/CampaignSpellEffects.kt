package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.SpellCircle
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.applySpellRider

/** Executes the admitted profile using shared engine effects; [CampaignCasting] alone owns admission and action payment. */
internal class CampaignSpellEffects(private val targets: CampaignCastingTargets) {
    /** Dispatches the single admitted effect; each beam resolves only its own dice and retains the unrolled remainder. */
    fun perform(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        trigger: Trigger,
        enemies: Set<ActorId>,
        combat: CombatEngine,
        circle: SpellCircle,
    ): CampaignBattleFrame = when (val effect = spell.resolution) {
        is Healing -> heal(sheet, frame, trigger, combat, effect, circle)
        is SpellAttack -> attackSpell(spell, sheet, frame, trigger, enemies, combat, effect)
        is SaveForNone -> saveForNone(sheet, frame, trigger, combat, effect)
        DartVolley -> error("Magic Missile requires a slot and dart allocation")
        DamageReaction -> error("Hellish Rebuke requires a damage reaction")
    }

    private fun heal(
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        trigger: Trigger,
        combat: CombatEngine,
        effect: Healing,
        circle: SpellCircle,
    ): CampaignBattleFrame {
        val paid = combat.apply(frame.state, trigger.copy(target = sheet.hero), Effect.CastWithSlot(circle))
        val faces = combat.rollHealing(effect.dice(circle), effect.sides)
        val bonus = sheet.subclass.discipleOfLifeBonus(circle)
        val amount = maxOf(0, faces.sum() + sheet.castingRoll().modifier + bonus)
        val healed = combat.apply(paid, trigger, Effect.Heal(amount)).copy(test = null, sight = null, impact = null)
        val delta = healed.fighters.getValue(trigger.target).actor.hp.value - frame.state.fighters.getValue(trigger.target).actor.hp.value
        return frame.copy(state = healed, hit = null, damage = null, healed = delta)
    }

    private fun attackSpell(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        trigger: Trigger,
        enemies: Set<ActorId>,
        combat: CombatEngine,
        effect: SpellAttack,
    ): CampaignBattleFrame {
        val path = requireNotNull(frame.state.lines[sheet.hero to trigger.target])
        val opposition = enemies.takeIf { effect.mode == SpellAttackMode.RANGED }
        val attack = combat.apply(frame.state, trigger, Effect.AttackRoll(sheet.castingRoll().trainedBonus, path, opposition))
        val hit = requireNotNull(attack.test).success
        val strike = effect.damage.strike(effect.dice(sheet.level))
        val damage = combat.apply(attack, trigger, Effect.DealDamage(strike, result = DamageBasis.ATTACK))
        val result = if (hit && effect.rider != null) damage.applySpellRider(sheet.hero, trigger.target, effect.rider) else damage
        val remaining = (frame.pendingBeams?.remaining ?: effect.attacks(sheet.level)) - 1
        return frame.copy(
            state = result,
            hit = hit,
            damage = result.impact?.taken ?: 0,
            healed = null,
            pendingBeams = remaining.takeIf { it > 0 }?.let { PendingSpellBeams(sheet.hero, spell, it) },
        )
    }

    private fun saveForNone(
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        trigger: Trigger,
        combat: CombatEngine,
        effect: SaveForNone,
    ): CampaignBattleFrame {
        val dc = sheet.castingRoll().saveDc
        val clean = frame.state.copy(impact = null, sight = null)
        val checked = combat.apply(clean, trigger, Effect.SavingThrow(targets.commonerDex, dc, effect.ability))
        val save = requireNotNull(checked.test)
        val result = if (save.success) {
            checked.copy(test = null)
        } else {
            combat.apply(checked, trigger, Effect.DealDamage(effect.damage.strike(CantripUpgrade.DAMAGE.count(sheet.level))))
        }
        return frame.copy(state = result, hit = null, damage = result.impact?.taken ?: 0, healed = null, spellSave = save)
    }
}
