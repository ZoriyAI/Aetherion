package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.SpellCircle
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.applySpellRider

/**
 * Executes the admitted profile using shared engine effects; [CampaignCasting] alone owns admission and action payment.
 * Potent Cantrip changes damage provenance while the original attack/save outcome and hit-only rider gates stay intact.
 */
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
        is SaveForNone -> saveForNone(spell, sheet, frame, trigger, combat, effect)
        is DartVolley -> error("Volley requires a slot and dart allocation")
        is DamageReaction -> error("Retaliation requires a damage reaction")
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

    /** A missed empowered cantrip uses the shared half-damage path; critical hits and ordinary misses retain their original rules. */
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
        val basis = if (!hit && potentCantrip(spell, sheet, frame)) DamageBasis.MISSED_ATTACK_FOR_HALF else DamageBasis.ATTACK
        val damage = combat.apply(attack, trigger, Effect.DealDamage(strike, result = basis))
        val result = if (hit && effect.rider != null) damage.applySpellRider(sheet.hero, trigger.target, effect.rider) else damage
        val remaining = (frame.pendingBeams?.remaining ?: effect.attacks(sheet.level)) - 1
        return frame.copy(
            state = result,
            hit = hit,
            potentCantrip = basis == DamageBasis.MISSED_ATTACK_FOR_HALF,
            damage = result.impact?.taken ?: 0,
            healed = null,
            pendingBeams = remaining.takeIf { it > 0 }?.let { PendingSpellBeams(sheet.hero, spell, it) },
        )
    }

    /** Preserves the real save outcome; Potent Cantrip requests existing save-for-half damage without any hit-only effect. */
    private fun saveForNone(
        spell: CampaignSpell,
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
        val reduced = save.success && potentCantrip(spell, sheet, frame)
        val result = if (save.success && !reduced) {
            checked.copy(test = null)
        } else {
            val basis = if (save.success) DamageBasis.SAVE_FOR_HALF else DamageBasis.DIRECT
            combat.apply(
                checked,
                trigger,
                Effect.DealDamage(effect.damage.strike(CantripUpgrade.DAMAGE.count(sheet.level)), result = basis),
            )
        }
        return frame.copy(
            state = result,
            hit = null,
            damage = result.impact?.taken ?: 0,
            healed = null,
            spellSave = save,
            potentCantrip = reduced,
        )
    }

    /** Historical resolution permission belongs to the frame; earned feature eligibility belongs to the sheet. */
    private fun potentCantrip(spell: CampaignSpell, sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean =
        frame.resolutionRules.allowsPotentCantrip && sheet.hasPotentCantrip(spell)
}
