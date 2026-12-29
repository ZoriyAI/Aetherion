package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellCastTiming
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.SpellFacts
import ai.aetherion.domain.SpellRange
import ai.aetherion.domain.SpellSchool
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.isRaging

/** Explicit preparation and touch targets; ReviewedHealing owns payment and healing. */
internal class CampaignBattleCure(private val catalog: CatalogRepository) {
    private val targets = CampaignCastingTargets(catalog)
    private val key = BlueprintId("spell:cure-wounds")
    private val header by lazy { readHeader() }

    fun canPrepare(basis: ClassBasis): Boolean {
        val tradition = campaignCureTradition(basis) ?: return false
        return tradition in (header?.classes ?: emptySet())
    }

    private fun readHeader(): SpellFacts? {
        val row = catalog.findRecord(key) ?: return null
        if (!admitted(row)) return null
        return row.facts.spell?.takeIf(::reviewed)
    }

    private fun admitted(row: CatalogRecord): Boolean = row.id == key &&
        row.domain == CatalogDomain.SPELL &&
        row.admission == CatalogAdmission.ACCEPTED &&
        row.facts.equipment == null &&
        row.facts.monster == null

    private fun reviewed(facts: SpellFacts): Boolean = facts.circle == 1 &&
        !facts.ritual &&
        !facts.concentration &&
        facts.range == SpellRange.Touch &&
        facts.parsedCastingTime()?.timing == SpellCastTiming.Action &&
        facts.school == SpellSchool.ABJURATION &&
        facts.components == setOf(SpellComponent.V, SpellComponent.S)

    fun available(sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean = available(sheet, frame, sheet.hero)

    fun available(sheet: CharacterSheet, frame: CampaignBattleFrame, target: ActorId): Boolean {
        if (!sheet.preparedCureWounds || !canPrepare(sheet.basis) || frame.order.current != sheet.hero) return false
        if (pending(frame) || !ready(sheet, frame)) return false
        return targetAvailable(sheet, frame, target) && frame.canSpendSlot(sheet.hero, 1)
    }

    private fun targetAvailable(sheet: CharacterSheet, frame: CampaignBattleFrame, target: ActorId): Boolean {
        val recipient = frame.state.fighters[target] ?: return false
        if (recipient.death.dead) return false
        if (target == sheet.hero) return true
        val caster = frame.state.fighters.getValue(sheet.hero)
        return frame.state.metric.feet(caster.point, recipient.point) <= 5.0 &&
            frame.state.lines[sheet.hero to target]?.directPath == true
    }

    private fun pending(frame: CampaignBattleFrame): Boolean = frame.truce ||
        frame.deathSaveDue ||
        frame.state.window != null ||
        frame.state.awaitingConcentration != null

    private fun ready(sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean {
        val unit = frame.state.fighters.getValue(sheet.hero)
        return !unit.isRaging &&
            !unit.unableToAct &&
            unit.actor.hp.value > 0 &&
            !sheet.armorProfile.untrainedArmor &&
            targets.freeHand(sheet) &&
            (unit.resources[Resource(Pool.ACTION)]?.left ?: 0) > 0
    }

    fun perform(sheet: CharacterSheet, frame: CampaignBattleFrame, combat: CombatEngine): CampaignBattleFrame =
        perform(sheet, frame, combat, sheet.hero)

    fun perform(sheet: CharacterSheet, frame: CampaignBattleFrame, combat: CombatEngine, target: ActorId): CampaignBattleFrame {
        require(available(sheet, frame, target))
        val tradition = requireNotNull(campaignCureTradition(sheet.basis))
        val trigger = Trigger(sheet.hero, target, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val prepared = PreparedCureWounds(tradition, sheet.scores, SpellCircle(1), sheet.subclass)
        val result = ReviewedHealing(catalog, combat).perform(frame.state, frame.order, trigger, frame.state.version, prepared)
        return frame.copy(state = result.state, hit = null, damage = null, healed = result.restored.value)
    }
}

internal fun campaignCureTradition(basis: ClassBasis): SpellClass? = when (basis) {
    ClassBasis.BARD -> SpellClass.BARD
    ClassBasis.CLERIC -> SpellClass.CLERIC
    ClassBasis.DRUID -> SpellClass.DRUID
    ClassBasis.PALADIN -> SpellClass.PALADIN
    ClassBasis.RANGER -> SpellClass.RANGER
    else -> null
}
