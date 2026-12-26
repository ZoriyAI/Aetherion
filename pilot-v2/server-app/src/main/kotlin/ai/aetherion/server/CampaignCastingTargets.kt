package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.Condition
import ai.aetherion.rules.SightLine

internal class CampaignCastingTargets(private val catalog: CatalogRepository) {
    fun available(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
    ): Boolean {
        val caster = frame.state.fighters[sheet.hero] ?: return false
        val recipient = frame.state.fighters[target] ?: return false
        if (recipient.death.dead) return false
        if (spell == CampaignSpell.FIRE_BOLT && target !in enemies) return false
        val maximum = if (spell == CampaignSpell.HEALING_WORD) 60 else 120
        if (frame.state.metric.feet(caster.point, recipient.point) > maximum) return false
        return perception(spell, caster, recipient, frame, target)
    }

    private fun perception(
        spell: CampaignSpell,
        caster: Combatant,
        recipient: Combatant,
        frame: CampaignBattleFrame,
        target: ActorId,
    ): Boolean {
        if (spell == CampaignSpell.HEALING_WORD && Condition.BLINDED in caster.conditions) return false
        if (target == caster.actor.id) return true
        val path = frame.state.lines[caster.actor.id to target] ?: return false
        return path.directPath && visibleOrAttack(spell, caster, recipient, target, path)
    }

    private fun visibleOrAttack(spell: CampaignSpell, caster: Combatant, recipient: Combatant, target: ActorId, path: SightLine): Boolean =
        when (spell) {
            CampaignSpell.FIRE_BOLT -> caster.instancesOf(Condition.CHARMED).none { it.source == target }
            CampaignSpell.HEALING_WORD ->
                path.visible &&
                    (Condition.INVISIBLE !in recipient.conditions || path.attackerDetectsInvisible)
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
        if (sheet.hero in enemies || !frame.state.fighters.keys.containsAll(enemies)) return false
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
