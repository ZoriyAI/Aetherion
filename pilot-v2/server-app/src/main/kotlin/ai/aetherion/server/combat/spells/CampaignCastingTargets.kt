package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.Feet
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.modifier
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.Condition
import ai.aetherion.rules.isRaging

/**
 * Shared pre-payment target and component checks for campaign casting and [CampaignDamageReaction].
 * Reads catalog equipment and battle facts; damage, saving throws and resource mutations belong to the engine.
 */
internal class CampaignCastingTargets(private val catalog: CatalogRepository) {
    /** Catalog-derived baseline used when a supported commoner target has no individual creature profile. */
    val commonerDex by lazy {
        val baseline = CampaignCommonerBaselinePolicy.read(catalog.findRecord(CampaignCommonerBaselinePolicy.KEY))
        AbilityScore(baseline.dexterity).modifier()
    }

    /** Requires an existing living target, legal components, recipient, range and the spell's perception facts. */
    fun available(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
    ): Boolean {
        val caster = frame.state.fighters[sheet.hero] ?: return false
        if (caster.isRaging) return false
        if (SpellComponent.S in spell.cost.components && !freeHand(sheet)) return false
        val recipient = frame.state.fighters[target] ?: return false
        if (!recipientReady(frame, recipient)) return false
        if (!allowedRecipient(spell, sheet, frame, caster, target, enemies)) return false
        if (!spell.range.reaches(frame.state.metric, caster.point, recipient.point)) return false
        return perception(spell, caster, recipient, frame, target)
    }

    /** A later beam never inherits a fallen target; other spell target policies retain their existing zero-HP semantics. */
    private fun recipientReady(frame: CampaignBattleFrame, recipient: Combatant): Boolean =
        !recipient.death.dead && (frame.pendingBeams == null || recipient.actor.hp.value > 0)

    private fun allowedRecipient(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        caster: Combatant,
        target: ActorId,
        enemies: Set<ActorId>,
    ): Boolean {
        if (spell.resolution is Healing) return true
        if (caster.instancesOf(Condition.CHARMED).any { it.source == target }) return false
        if (spell.resolution is DartVolley) return true
        if (target !in enemies || !validEnemies(sheet, frame, enemies)) return false
        return spell.resolution !is DamageReaction || commoner(frame, target)
    }

    /** Identifies targets without form or creature profiles, the supported defender shape for [CampaignDamageReaction]. */
    fun commoner(frame: CampaignBattleFrame, target: ActorId): Boolean {
        val recipient = frame.state.fighters.getValue(target)
        return recipient.form == null && recipient.creature == null
    }

    private fun validEnemies(sheet: CharacterSheet, frame: CampaignBattleFrame, enemies: Set<ActorId>) =
        sheet.hero !in enemies && frame.state.fighters.keys.containsAll(enemies)

    private fun perception(
        spell: CampaignSpell,
        caster: Combatant,
        recipient: Combatant,
        frame: CampaignBattleFrame,
        target: ActorId,
    ): Boolean {
        val sightRequired = spell.resolution !is SpellAttack
        if (sightRequired && Condition.BLINDED in caster.conditions) return false
        if (target == caster.actor.id) return true
        val path = frame.state.lines[caster.actor.id to target] ?: return false
        if (!sightRequired) return path.directPath
        return path.visible && (Condition.INVISIBLE !in recipient.conditions || path.attackerDetectsInvisible)
    }

    /** Resolves accepted held-weapon hand requirements and the shield; unknown or foreign equipment fails closed. */
    fun freeHand(sheet: CharacterSheet): Boolean {
        val held = sheet.held ?: return true
        if (held.owner != sheet.hero.raw) return false
        val row = catalog.findRecord(BlueprintId(held.id)) ?: return false
        if (row.domain != CatalogDomain.WEAPON || row.admission != CatalogAdmission.ACCEPTED) return false
        val weapon = row.facts.equipment?.weapon ?: return false
        return weapon.handsRequired.value + (if (sheet.shield) 1 else 0) < 2
    }

    /** Validate missing opposition/sight facts before the action is paid; the engine owns disadvantage. */
    fun opposition(sheet: CharacterSheet, frame: CampaignBattleFrame, target: ActorId, enemies: Set<ActorId>): Boolean {
        val caster = frame.state.fighters.getValue(sheet.hero)
        return enemies.all { enemy ->
            val unit = frame.state.fighters.getValue(enemy)
            enemy == target ||
                unit.unableToAct ||
                Condition.BLINDED in unit.conditions ||
                !frame.state.metric.within(caster.point, unit.point, Feet(5)) ||
                frame.state.lines[enemy to sheet.hero] != null
        }
    }
}
