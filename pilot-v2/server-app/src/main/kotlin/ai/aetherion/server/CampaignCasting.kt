package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.Trigger

/** Campaign admission and effect composition; CombatEngine owns all resource, roll and health transitions. */
internal class CampaignCasting(catalog: CatalogRepository) {
    private val headers = CampaignCastingCatalog(catalog)
    private val targets = CampaignCastingTargets(catalog)
    val missiles = CampaignMagicMissile(this)
    val rebuke: HellishRebuke = HellishRebuke(catalog)
    private val commonerDex by lazy {
        val baseline = CampaignCommonerBaselinePolicy.read(catalog.findRecord(CampaignCommonerBaselinePolicy.KEY))
        Math.floorDiv(baseline.dexterity - 10, 2)
    }

    fun options(basis: ClassBasis): List<CampaignSpell> = CampaignSpell.entries.filter { headers.admitted(it, basis) }

    fun available(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
        circle: Int = 1,
    ): Boolean = spell.resolution != SpellResolution.REBUKE &&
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
            (caster.resources[Resource(spell.pool())]?.left ?: 0) > 0
    }

    private fun paymentReady(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
        circle: Int,
    ): Boolean = when (spell.resolution) {
        SpellResolution.HEAL -> canSpendSlot(sheet, frame, 1)
        SpellResolution.RANGED_ATTACK -> targets.freeHand(sheet) && targets.opposition(sheet, frame, target, enemies)
        SpellResolution.DARTS -> targets.freeHand(sheet) && canSpendSlot(sheet, frame, circle)
        SpellResolution.DEX_SAVE -> targets.freeHand(sheet) && targets.commoner(frame, target)
        SpellResolution.REBUKE -> false
    }

    private fun canSpendSlot(sheet: CharacterSheet, frame: CampaignBattleFrame, circle: Int): Boolean =
        sheet.hero !in frame.state.slotCasters && hasSlot(sheet, frame, circle)

    private fun hasSlot(sheet: CharacterSheet, frame: CampaignBattleFrame, circle: Int = 1): Boolean {
        val slot = frame.state.fighters.getValue(sheet.hero).actor.slots.singleOrNull { it.circle.value == circle } ?: return false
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
        val paid = frame.copy(state = combat.apply(frame.state, payer, Effect.SpendResource(Resource(spell.pool()))))
        return when (spell.resolution) {
            SpellResolution.HEAL -> heal(sheet, paid, trigger, combat)
            SpellResolution.RANGED_ATTACK -> bolt(sheet, paid, trigger, enemies, combat, spell)
            SpellResolution.DEX_SAVE -> flame(sheet, paid, trigger, combat)
            SpellResolution.DARTS -> error("Magic Missile requires a slot and dart allocation")
            SpellResolution.REBUKE -> error("Hellish Rebuke requires a damage reaction")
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
        spell: CampaignSpell,
    ): CampaignBattleFrame {
        val path = requireNotNull(frame.state.lines[sheet.hero to trigger.target])
        val attack = combat.apply(frame.state, trigger, Effect.AttackRoll(headers.modifier(sheet) + sheet.proficiencyBonus, path, enemies))
        val hit = requireNotNull(attack.test).success
        val result = combat.apply(attack, trigger, Effect.DealDamage(spell.strike(), result = DamageBasis.ATTACK))
        return frame.copy(state = result, hit = hit, damage = result.impact?.taken ?: 0, healed = null)
    }

    private fun flame(sheet: CharacterSheet, frame: CampaignBattleFrame, trigger: Trigger, combat: CombatEngine): CampaignBattleFrame {
        val dc = DifficultyClass(8 + sheet.proficiencyBonus + headers.modifier(sheet))
        val clean = frame.state.copy(impact = null, sight = null)
        val checked = combat.apply(clean, trigger, Effect.SavingThrow(commonerDex, dc, SaveAbility.DEX))
        val save = requireNotNull(checked.test)
        val result = if (save.success) {
            checked.copy(test = null)
        } else {
            combat.apply(checked, trigger, Effect.DealDamage(CampaignSpell.SACRED_FLAME.strike()))
        }
        return frame.copy(state = result, hit = null, damage = result.impact?.taken ?: 0, healed = null, spellSave = save)
    }
}

private fun CampaignSpell.pool(): Pool = when (resolution) {
    SpellResolution.HEAL -> Pool.BONUS_ACTION
    SpellResolution.RANGED_ATTACK, SpellResolution.DEX_SAVE, SpellResolution.DARTS -> Pool.ACTION
    SpellResolution.REBUKE -> Pool.REACTION
}

private fun CampaignSpell.strike(): WeaponStrike {
    val (type, sides) = when (this) {
        CampaignSpell.FIRE_BOLT -> DamageType.FIRE to 10
        CampaignSpell.POISON_SPRAY -> DamageType.POISON to 12
        CampaignSpell.ELDRITCH_BLAST -> DamageType.FORCE to 10
        CampaignSpell.SACRED_FLAME -> DamageType.RADIANT to 8
        CampaignSpell.HEALING_WORD -> error("Healing Word is not a damage effect")
        CampaignSpell.MAGIC_MISSILE -> error("Magic Missile resolves individual darts")
        CampaignSpell.HELLISH_REBUKE -> error("Hellish Rebuke resolves its damage reaction separately")
    }
    return WeaponStrike(type, DamageDice(DiceCount(1), DieSides(sides)), null)
}
