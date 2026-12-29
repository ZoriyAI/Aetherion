package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger

/** Campaign admission and effect composition; CombatEngine owns all resource, roll and health transitions. */
internal class CampaignCasting(catalog: CatalogRepository) {
    private val headers = CampaignCastingCatalog(catalog)
    private val targets = CampaignCastingTargets(catalog)
    val missiles = CampaignMagicMissile(this)
    val rebuke: HellishRebuke = HellishRebuke(catalog)
    fun options(basis: ClassBasis): List<CampaignSpell> = CampaignSpell.entries.filter { headers.admitted(it, basis) }

    fun available(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
        circle: Int = 1,
    ): Boolean = spell.resolution != DamageReaction &&
        spell in sheet.spells &&
        headers.admitted(spell, sheet.basis) &&
        frameReady(sheet, frame) &&
        casterReady(spell, sheet, frame) &&
        targets.available(spell, sheet, frame, target, enemies) &&
        paymentReady(spell, sheet, frame, target, enemies, circle)

    private fun frameReady(sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean = frame.order.current == sheet.hero &&
        !frame.truce &&
        !frame.deathSaveDue &&
        frame.passage == null &&
        frame.state.window == null &&
        frame.state.awaitingConcentration == null &&
        frame.state.version <= Long.MAX_VALUE - 3 &&
        frame.order.entries.map { it.actor }.toSet() == frame.state.fighters.keys

    private fun casterReady(spell: CampaignSpell, sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean {
        val caster = frame.state.fighters[sheet.hero] ?: return false
        return !caster.unableToAct &&
            !caster.death.dead &&
            !sheet.armorProfile.untrainedArmor &&
            (caster.resources[Resource(spell.cost.pool)]?.left ?: 0) > 0
    }

    private fun paymentReady(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
        circle: Int,
    ): Boolean = when (spell.resolution) {
        is Healing -> circle == spell.cost.circle && frame.canSpendSlot(sheet.hero, circle)
        is RangedSpellAttack -> targets.opposition(sheet, frame, target, enemies)
        DartVolley -> frame.canSpendSlot(sheet.hero, circle)
        is SaveForNone -> targets.commoner(frame, target)
        DamageReaction -> false
    }

    fun perform(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
        combat: CombatEngine,
    ): CampaignBattleFrame {
        require(available(spell, sheet, frame, target, enemies))
        val trigger = Trigger(sheet.hero, target, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val payer = trigger.copy(target = sheet.hero)
        val paid = frame.copy(state = combat.apply(frame.state, payer, Effect.SpendResource(Resource(spell.cost.pool))))
        return when (val effect = spell.resolution) {
            is Healing -> heal(sheet, paid, trigger, combat, effect, SpellCircle(spell.cost.circle))
            is RangedSpellAttack -> bolt(sheet, paid, trigger, enemies, combat, effect)
            is SaveForNone -> saveForNone(sheet, paid, trigger, combat, effect)
            DartVolley -> error("Magic Missile requires a slot and dart allocation")
            DamageReaction -> error("Hellish Rebuke requires a damage reaction")
        }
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
        val faces = combat.rollHealing(effect.count, effect.sides)
        val bonus = sheet.subclass.discipleOfLifeBonus(circle)
        val amount = maxOf(0, faces.sum() + headers.modifier(sheet) + bonus)
        val healed = combat.apply(paid, trigger, Effect.Heal(amount)).copy(test = null, sight = null, impact = null)
        val delta = healed.fighters.getValue(trigger.target).actor.hp.value - frame.state.fighters.getValue(trigger.target).actor.hp.value
        return frame.copy(state = healed, hit = null, damage = null, healed = delta)
    }

    private fun bolt(
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        trigger: Trigger,
        enemies: Set<ActorId>,
        combat: CombatEngine,
        effect: RangedSpellAttack,
    ): CampaignBattleFrame {
        val path = requireNotNull(frame.state.lines[sheet.hero to trigger.target])
        val attack = combat.apply(frame.state, trigger, Effect.AttackRoll(headers.modifier(sheet) + sheet.proficiencyBonus, path, enemies))
        val hit = requireNotNull(attack.test).success
        val result = combat.apply(attack, trigger, Effect.DealDamage(effect.damage.strike(), result = DamageBasis.ATTACK))
        return frame.copy(state = result, hit = hit, damage = result.impact?.taken ?: 0, healed = null)
    }

    private fun saveForNone(
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        trigger: Trigger,
        combat: CombatEngine,
        effect: SaveForNone,
    ): CampaignBattleFrame {
        val dc = DifficultyClass(headers.saveDc(sheet))
        val clean = frame.state.copy(impact = null, sight = null)
        val checked = combat.apply(clean, trigger, Effect.SavingThrow(targets.commonerDex, dc, effect.ability))
        val save = requireNotNull(checked.test)
        val result = if (save.success) {
            checked.copy(test = null)
        } else {
            combat.apply(checked, trigger, Effect.DealDamage(effect.damage.strike()))
        }
        return frame.copy(state = result, hit = null, damage = result.impact?.taken ?: 0, healed = null, spellSave = save)
    }
}
