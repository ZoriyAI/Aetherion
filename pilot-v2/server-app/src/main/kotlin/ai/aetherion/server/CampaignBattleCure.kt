package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellCastTiming
import ai.aetherion.domain.SpellCircle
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

    /** An omitted circle means first level; admission never substitutes a higher remaining slot. */
    fun available(sheet: CharacterSheet, frame: CampaignBattleFrame, target: ActorId, circle: Int = 1): Boolean {
        if (!sheet.preparedCureWounds || !canPrepare(sheet.basis) || frame.order.current != sheet.hero) return false
        if (pending(frame) || !ready(sheet, frame)) return false
        return targetAvailable(sheet, frame, target) && circle >= 1 && frame.canSpendSlot(sheet.hero, circle)
    }

    /** Lists each actually held circle separately so the player owns every upcast expenditure. */
    fun orders(sheet: CharacterSheet, frame: CampaignBattleFrame): List<String> =
        frame.state.fighters.getValue(sheet.hero).actor.slots.flatMap { slot ->
            val circle = slot.circle.value
            frame.state.fighters.keys.filter { available(sheet, frame, it, circle) }
                .map { if (circle == 1) "CURE:${it.raw}" else "CURE:$circle:${it.raw}" }
        }

    private fun targetAvailable(sheet: CharacterSheet, frame: CampaignBattleFrame, target: ActorId): Boolean {
        val recipient = frame.state.fighters[target] ?: return false
        if (recipient.death.dead) return false
        if (target == sheet.hero) return true
        val caster = frame.state.fighters.getValue(sheet.hero)
        return SpellRange.Touch.reaches(frame.state.metric.feet(caster.point, recipient.point)) &&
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

    /** Revalidates the explicitly selected circle before ReviewedHealing spends it and rolls the matching dice. */
    fun perform(
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        combat: CombatEngine,
        target: ActorId,
        circle: Int = 1,
    ): CampaignBattleFrame {
        require(available(sheet, frame, target, circle))
        val tradition = requireNotNull(campaignCureTradition(sheet.basis))
        val trigger = Trigger(sheet.hero, target, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val prepared = PreparedCureWounds(tradition, sheet.scores, SpellCircle(circle), sheet.subclass)
        val result = ReviewedHealing(catalog, combat).perform(frame.state, frame.order, trigger, frame.state.version, prepared)
        return frame.copy(state = result.state, hit = null, damage = null, healed = result.restored.value)
    }
}

/** Presentation of an already validated explicit healing-slot order; names cannot select a rule or circle. */
internal fun healingSlotPrompt(key: String, name: (String) -> String?, language: RuleLanguage): String? {
    val parts = key.split(':', limit = 3)
    if (parts.size != 3 || parts[0] !in setOf("CURE", "HEALING_WORD")) return null
    val circle = parts[1].toIntOrNull()?.takeIf { it in 2..9 } ?: return null
    val target = name(parts[2]) ?: return null
    return when (language) {
        RuleLanguage.RU -> {
            val (action, spell) = mapOf(
                "HEALING_WORD" to ("бонусное действие" to "Лечащее слово"),
                "CURE" to ("действие" to "Лечение ран"),
            ).getValue(parts[0])
            "Использовать $action и ячейку $circle-го круга для $spell? Цель — $target."
        }
        RuleLanguage.EN -> {
            val (action, spell) = mapOf(
                "HEALING_WORD" to ("a Bonus Action" to "Healing Word"),
                "CURE" to ("an action" to "Cure Wounds"),
            ).getValue(parts[0])
            "Spend $action and a level $circle slot on $spell? Target: $target."
        }
    }
}
