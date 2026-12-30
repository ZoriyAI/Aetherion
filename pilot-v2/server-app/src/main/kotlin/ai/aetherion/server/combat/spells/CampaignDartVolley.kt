package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Impact
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger

internal data class MissileHit(val target: ActorId, val rolled: Int, val taken: Int)
internal data class MissileSave(val trigger: Trigger, val impact: Impact)

/** Resolves catalog [DartVolley] profiles; every dart rolls before queued concentration saves. */
internal class CampaignDartVolley(private val casting: CampaignCasting) {
    /** Offers every known volley and legal allocation without selecting a prototype by catalog order. */
    fun orders(sheet: CharacterSheet, frame: CampaignBattleFrame, enemies: Set<ActorId>): List<String> {
        val slots = frame.state.fighters.getValue(sheet.hero).actor.slots
            .filter { it.used.value < it.max.value }
        return sheet.spells.filter { it.resolution is DartVolley }.flatMap { spell ->
            val volley = spell.resolution as DartVolley
            slots.flatMap { slot ->
                val circle = slot.circle.value
                val targets = frame.state.fighters.keys.filter {
                    casting.available(spell, sheet, frame, it, enemies, circle)
                }.sortedBy { it.raw }
                allocations(targets, volley.count(SpellCircle(circle))).map { encode(spell, circle, it) }
            }
        }
    }

    /** Revalidates the complete allocation before payment, retaining the historical dart and save journal fields. */
    fun perform(
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        enemies: Set<ActorId>,
        key: String,
        combat: CombatEngine,
    ): CampaignBattleFrame {
        val (spell, circle, darts) = decode(key)
        val volley = spell.resolution as DartVolley
        require(
            darts.size == volley.count(SpellCircle(circle)) &&
                darts.all {
                    casting.available(spell, sheet, frame, it, enemies, circle)
                },
        )
        val payer = Trigger(sheet.hero, sheet.hero, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val action = combat.apply(frame.state, payer, Effect.SpendResource(Resource(spell.cost.pool)))
        val paid = combat.apply(action, payer, Effect.CastWithSlot(SpellCircle(circle)))
        val strike = volley.damage.strike()
        val hits = mutableListOf<MissileHit>()
        val saves = mutableListOf<MissileSave>()
        var state = paid
        for (target in darts) {
            val trigger = payer.copy(target = target)
            val hit = combat.apply(state, trigger, Effect.DealDamage(strike, bonus = volley.damage.bonus))
            val impact = requireNotNull(hit.impact)
            hits.add(MissileHit(target, impact.rolled, impact.taken))
            if (hit.awaitingConcentration != null) saves.add(MissileSave(trigger, impact))
            state = hit.copy(awaitingConcentration = null)
        }
        val ready = frame.copy(
            state = state,
            hit = null,
            damage = hits.sumOf { it.taken },
            healed = null,
            missileHits = hits,
            missileSaves = saves,
        )
        return ready.openNextMissileSave()
    }

    private fun encode(spell: CampaignSpell, circle: Int, darts: List<ActorId>) =
        "${spell.name}:$circle:${darts.joinToString(",") { it.raw }}"

    /** Legacy order names identify a profile only; its resolution supplies every executable rule. */
    private fun decode(key: String): Triple<CampaignSpell, Int, List<ActorId>> {
        val parts = key.split(':', limit = 3)
        require(parts.size == 3)
        val spell = requireNotNull(CampaignSpell.byOrder(parts[0]))
        require(spell.resolution is DartVolley)
        val circle = parts[1].toInt()
        require(circle in 1..9)
        return Triple(spell, circle, parts[2].split(',').map(::ActorId))
    }

    private fun allocations(targets: List<ActorId>, count: Int): List<List<ActorId>> {
        val result = mutableListOf<List<ActorId>>()
        fun visit(start: Int, remaining: Int, prefix: List<ActorId>) {
            if (remaining == 0) {
                result.add(prefix)
                return
            }
            for (index in start until targets.size) visit(index, remaining - 1, prefix + targets[index])
        }
        visit(0, count, emptyList())
        return result
    }
}

/** Resume saves in dart order, skipping creatures whose concentration has already ended. */
internal fun CampaignBattleFrame.openNextMissileSave(): CampaignBattleFrame {
    val remaining = missileSaves.dropWhile {
        state.fighters.getValue(it.trigger.target).actor.activeConcentrations.isEmpty()
    }
    val next = remaining.firstOrNull() ?: return copy(missileSaves = emptyList())
    return copy(
        state = state.copy(awaitingConcentration = next.trigger, impact = next.impact),
        missileSaves = remaining.drop(1),
    )
}

/** Presents a validated volley allocation without assigning it a fixed fictional identity. */
internal fun missilePrompt(key: String, name: (String) -> String?, language: RuleLanguage): String? {
    val parts = key.split(':', limit = 3)
    if (parts.size != 3) return null
    val volley = CampaignSpell.byOrder(parts[0])?.resolution as? DartVolley ?: return null
    val circle = parts[1].toIntOrNull()?.takeIf { it in 1..9 } ?: return null
    val darts = parts[2].split(',')
    if (darts.size != volley.count(SpellCircle(circle))) return null
    val allocation = darts.groupingBy { it }.eachCount().map { (id, count) ->
        val label = name(id) ?: return null
        "$label × $count"
    }.joinToString(", ")
    return when (language) {
        RuleLanguage.RU -> "Использовать действие и ячейку $circle-го круга для заклинания ($allocation)?"
        RuleLanguage.EN -> "Spend an action and a level $circle slot on the spell ($allocation)?"
    }
}
