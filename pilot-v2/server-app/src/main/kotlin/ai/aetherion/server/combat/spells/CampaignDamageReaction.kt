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

/** Pending reaction identity and triggering damage, revalidated against [CampaignDamageReaction.offer] before payment. */
internal data class RebukeOffer(val caster: ActorId, val attacker: ActorId, val damage: Int, val dc: Int)

/** Applied reaction outcome retained on the battle frame for projection; [damage] is the actual damage taken. */
internal data class RebukeResult(val target: ActorId, val dc: Int, val success: Boolean, val automaticFailure: Boolean, val damage: Int)

/**
 * Resolves one known [DamageReaction] profile against the actual damaging NPC supplied by the caller.
 * [CampaignCastingTargets] validates the target; engine effects spend the declared action resource and pact slot, then resolve save and health.
 */
internal class CampaignDamageReaction(catalog: CatalogRepository) {
    private val headers = CampaignCastingCatalog(catalog)
    private val targets = CampaignCastingTargets(catalog)

    /** Offers a known, admitted and affordable spell only when battle ordering and target facts permit resolution. */
    fun offer(sheet: CharacterSheet, frame: CampaignBattleFrame, attacker: ActorId, damage: Int): RebukeOffer? {
        val spell = candidate(sheet) ?: return null
        if (damage <= 0 || attacker == sheet.hero || spell !in sheet.spells || !headers.admitted(spell, sheet.basis)) return null
        if (!frameReady(frame) || !casterReady(spell, sheet, frame)) return null
        if (!targets.available(spell, sheet, frame, attacker, setOf(attacker))) return null
        return RebukeOffer(sheet.hero, attacker, damage, sheet.castingRoll().saveDc.value)
    }

    private fun frameReady(frame: CampaignBattleFrame): Boolean = !frame.truce &&
        frame.rebuke == null &&
        frame.state.window == null &&
        frame.state.awaitingConcentration == null &&
        frame.state.version <= Long.MAX_VALUE - 4 &&
        frame.order.entries.map { it.actor }.toSet() == frame.state.fighters.keys

    private fun casterReady(spell: CampaignSpell, sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean {
        val caster = frame.state.fighters[sheet.hero] ?: return false
        return !caster.unableToAct &&
            !caster.death.dead &&
            caster.form == null &&
            caster.creature == null &&
            !sheet.armorProfile.untrainedArmor &&
            canPay(spell, sheet, frame)
    }

    private fun canPay(spell: CampaignSpell, sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean {
        val caster = frame.state.fighters.getValue(sheet.hero)
        val circle = pactCircle(sheet) ?: return false
        if (caster.actor.slots.size != 1 || circle < spell.cost.circle) return false
        return (caster.resources[Resource(spell.cost.pool)]?.left ?: 0) > 0 &&
            frame.canSpendSlot(sheet.hero, circle)
    }

    /** Declining only clears the offer; accepting revalidates it before spending the reaction and slot through [CombatEngine]. */
    fun resolve(sheet: CharacterSheet, frame: CampaignBattleFrame, combat: CombatEngine, accept: Boolean): CampaignBattleFrame {
        val pending = requireNotNull(frame.rebuke)
        require(pending.caster == sheet.hero)
        val clean = frame.copy(rebuke = null, rebukeResult = null)
        if (!accept) return clean
        require(offer(sheet, clean, pending.attacker, pending.damage) == pending)
        val spell = requireNotNull(candidate(sheet))
        val effect = spell.resolution as DamageReaction
        val trigger = Trigger(sheet.hero, pending.attacker, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val payer = trigger.copy(target = sheet.hero)
        val state = clean.state.copy(test = null, impact = null, sight = null)
        val reaction = combat.apply(state, payer, Effect.SpendResource(Resource(spell.cost.pool)))
        val circle = requireNotNull(pactCircle(sheet))
        val paid = combat.apply(reaction, payer, Effect.CastWithSlot(SpellCircle(circle)))
        val path = requireNotNull(paid.lines[sheet.hero to pending.attacker])
        val check = Effect.SavingThrow(targets.commonerDex + path.defenseBonus, DifficultyClass(pending.dc), effect.ability)
        val saved = combat.apply(paid, trigger, check)
        val save = requireNotNull(saved.test)
        val strike = effect.strike(SpellCircle(circle))
        val result = combat.apply(saved, trigger, Effect.DealDamage(strike, result = DamageBasis.SAVE_FOR_HALF))
        val taken = requireNotNull(result.impact).taken
        return clean.copy(
            state = result,
            hit = null,
            damage = taken,
            healed = null,
            spellSave = save,
            rebukeResult = RebukeResult(pending.attacker, pending.dc, save.success, save.automaticFailure, taken),
        )
    }

    /** Refuses an ambiguous reaction choice; catalog order never chooses a spell on the player's behalf. */
    private fun candidate(sheet: CharacterSheet): CampaignSpell? = sheet.spells.filter { it.resolution is DamageReaction }.singleOrNull()

    /** The supported pact caster has one slot level: accepting this reaction explicitly spends that pact slot. */
    private fun pactCircle(sheet: CharacterSheet): Int? = CharacterLevelSlots.forSheet(sheet).singleOrNull()?.circle
}
