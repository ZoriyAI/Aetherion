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

internal data class RebukeOffer(val caster: ActorId, val attacker: ActorId, val damage: Int, val dc: Int)
internal data class RebukeResult(val target: ActorId, val dc: Int, val success: Boolean, val automaticFailure: Boolean, val damage: Int)

/** The caller supplies the actual damaging NPC; engine effects own the reaction, slot, save and health. */
internal class HellishRebuke(catalog: CatalogRepository) {
    private val headers = CampaignCastingCatalog(catalog)
    private val targets = CampaignCastingTargets(catalog)
    private val commonerDex by lazy {
        val baseline = CampaignCommonerBaselinePolicy.read(catalog.findRecord(CampaignCommonerBaselinePolicy.KEY))
        Math.floorDiv(baseline.dexterity - 10, 2)
    }

    fun offer(sheet: CharacterSheet, frame: CampaignBattleFrame, attacker: ActorId, damage: Int): RebukeOffer? {
        val spell = CampaignSpell.HELLISH_REBUKE
        if (damage <= 0 || attacker == sheet.hero || spell !in sheet.spells || !headers.admitted(spell, sheet.basis)) return null
        if (!frameReady(frame) || !casterReady(sheet, frame)) return null
        if (!targets.freeHand(sheet) || !targets.available(spell, sheet, frame, attacker, setOf(attacker))) return null
        return RebukeOffer(sheet.hero, attacker, damage, 8 + sheet.proficiencyBonus + headers.modifier(sheet))
    }

    private fun frameReady(frame: CampaignBattleFrame): Boolean = !frame.truce &&
        frame.rebuke == null &&
        frame.state.window == null &&
        frame.state.awaitingConcentration == null &&
        frame.state.version <= Long.MAX_VALUE - 4 &&
        frame.order.entries.map { it.actor }.toSet() == frame.state.fighters.keys

    private fun casterReady(sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean {
        val caster = frame.state.fighters[sheet.hero] ?: return false
        return !caster.unableToAct &&
            !caster.death.dead &&
            caster.form == null &&
            caster.creature == null &&
            !sheet.armorProfile.untrainedArmor &&
            canPay(sheet, frame)
    }

    private fun canPay(sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean {
        val caster = frame.state.fighters.getValue(sheet.hero)
        val slot = caster.actor.slots.singleOrNull { it.circle.value == 1 } ?: return false
        return (caster.resources[Resource(Pool.REACTION)]?.left ?: 0) > 0 &&
            sheet.hero !in frame.state.slotCasters &&
            slot.used.value < slot.max.value
    }

    fun resolve(sheet: CharacterSheet, frame: CampaignBattleFrame, combat: CombatEngine, accept: Boolean): CampaignBattleFrame {
        val pending = requireNotNull(frame.rebuke)
        require(pending.caster == sheet.hero)
        val clean = frame.copy(rebuke = null, rebukeResult = null)
        if (!accept) return clean
        require(offer(sheet, clean, pending.attacker, pending.damage) == pending)
        val trigger = Trigger(sheet.hero, pending.attacker, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val payer = trigger.copy(target = sheet.hero)
        val state = clean.state.copy(test = null, impact = null, sight = null)
        val reaction = combat.apply(state, payer, Effect.SpendResource(Resource(Pool.REACTION)))
        val paid = combat.apply(reaction, payer, Effect.CastWithSlot(SpellCircle(1)))
        val path = requireNotNull(paid.lines[sheet.hero to pending.attacker])
        val check = Effect.SavingThrow(commonerDex + path.defenseBonus, DifficultyClass(pending.dc), SaveAbility.DEX)
        val saved = combat.apply(paid, trigger, check)
        val save = requireNotNull(saved.test)
        val strike = WeaponStrike(DamageType.FIRE, DamageDice(DiceCount(2), DieSides(10)), null)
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
}
