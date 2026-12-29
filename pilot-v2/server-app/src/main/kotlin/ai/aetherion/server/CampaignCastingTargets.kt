package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.Condition
import ai.aetherion.rules.isRaging

internal class CampaignCastingTargets(private val catalog: CatalogRepository) {
    fun available(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
    ): Boolean {
        val caster = frame.state.fighters[sheet.hero] ?: return false
        if (caster.isRaging) return false
        val recipient = frame.state.fighters[target] ?: return false
        if (recipient.death.dead) return false
        if (!allowedRecipient(spell, sheet, frame, caster, target, enemies)) return false
        if (frame.state.metric.feet(caster.point, recipient.point) > spell.feet) return false
        return perception(spell, caster, recipient, frame, target)
    }

    private fun allowedRecipient(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        caster: Combatant,
        target: ActorId,
        enemies: Set<ActorId>,
    ): Boolean {
        if (spell.resolution == SpellResolution.HEAL) return true
        if (caster.instancesOf(Condition.CHARMED).any { it.source == target }) return false
        if (spell.resolution == SpellResolution.DARTS) return true
        if (target !in enemies || !validEnemies(sheet, frame, enemies)) return false
        return spell.resolution != SpellResolution.REBUKE || commoner(frame, target)
    }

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
        val sightRequired = spell.resolution != SpellResolution.RANGED_ATTACK
        if (sightRequired && Condition.BLINDED in caster.conditions) return false
        if (target == caster.actor.id) return true
        val path = frame.state.lines[caster.actor.id to target] ?: return false
        if (!sightRequired) return path.directPath
        return path.visible && (Condition.INVISIBLE !in recipient.conditions || path.attackerDetectsInvisible)
    }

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
                frame.state.metric.feet(caster.point, unit.point) > 5.0 ||
                frame.state.lines[enemy to sheet.hero] != null
        }
    }
}
