package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger

/** Campaign admission and effect composition; CombatEngine owns all resource, roll and health transitions. */
internal class CampaignCasting(catalog: CatalogRepository) {
    private val headers = CampaignCastingCatalog(catalog)
    private val targets = CampaignCastingTargets(catalog)

    fun options(basis: ClassBasis): List<CampaignSpell> = CampaignSpell.entries.filter { headers.admitted(it, basis) }

    fun available(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
    ): Boolean = spell in sheet.spells &&
        headers.admitted(spell, sheet.basis) &&
        frameReady(sheet, frame) &&
        casterReady(spell, sheet, frame) &&
        targets.available(spell, sheet, frame, target, enemies) &&
        paymentReady(spell, sheet, frame, target, enemies)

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
            (caster.resources[Resource(pool(spell))]?.left ?: 0) > 0
    }

    private fun paymentReady(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
    ): Boolean = when (spell) {
        CampaignSpell.HEALING_WORD ->
            sheet.hero !in frame.state.slotCasters &&
                hasSlot(sheet, frame)
        CampaignSpell.FIRE_BOLT -> targets.freeHand(sheet) && targets.opposition(sheet, frame, target, enemies)
    }

    private fun hasSlot(sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean {
        val slot = frame.state.fighters.getValue(sheet.hero).actor.slots.singleOrNull { it.circle == SpellCircle(1) } ?: return false
        return slot.used.value < slot.max.value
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
        val paid = frame.copy(state = combat.apply(frame.state, payer, Effect.SpendResource(Resource(pool(spell)))))
        return when (spell) {
            CampaignSpell.HEALING_WORD -> heal(sheet, paid, trigger, combat)
            CampaignSpell.FIRE_BOLT -> bolt(sheet, paid, trigger, enemies, combat)
        }
    }

    private fun heal(sheet: CharacterSheet, frame: CampaignBattleFrame, trigger: Trigger, combat: CombatEngine): CampaignBattleFrame {
        val paid = combat.apply(frame.state, trigger.copy(target = sheet.hero), Effect.CastWithSlot(SpellCircle(1)))
        val faces = combat.rollHealing(DiceCount(2), DieSides(4))
        val amount = maxOf(0, faces.sum() + headers.modifier(sheet))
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
    ): CampaignBattleFrame {
        val path = requireNotNull(frame.state.lines[sheet.hero to trigger.target])
        val attack = combat.apply(frame.state, trigger, Effect.AttackRoll(headers.modifier(sheet) + sheet.proficiencyBonus, path, enemies))
        val hit = requireNotNull(attack.test).success
        val strike = WeaponStrike(DamageType.FIRE, DamageDice(DiceCount(1), DieSides(10)), null)
        val result = combat.apply(attack, trigger, Effect.DealDamage(strike, result = DamageBasis.ATTACK))
        return frame.copy(state = result, hit = hit, damage = result.impact?.taken ?: 0, healed = null)
    }

    private fun pool(spell: CampaignSpell): Pool = when (spell) {
        CampaignSpell.HEALING_WORD -> Pool.BONUS_ACTION
        CampaignSpell.FIRE_BOLT -> Pool.ACTION
    }
}
