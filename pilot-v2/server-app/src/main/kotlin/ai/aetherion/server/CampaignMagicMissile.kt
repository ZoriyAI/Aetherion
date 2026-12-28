package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Impact
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger

internal data class MissileHit(val target: ActorId, val rolled: Int, val taken: Int)
internal data class MissileSave(val trigger: Trigger, val impact: Impact)

/** Each dart has its own damage roll. All damage is applied before any concentration save. */
internal class CampaignMagicMissile(private val casting: CampaignCasting) {
    fun orders(sheet: CharacterSheet, frame: CampaignBattleFrame, enemies: Set<ActorId>): List<String> {
        val slots = frame.state.fighters.getValue(sheet.hero).actor.slots
            .filter { it.used.value < it.max.value }
        return slots.flatMap { slot ->
            val circle = slot.circle.value
            val targets = frame.state.fighters.keys.filter {
                casting.available(CampaignSpell.MAGIC_MISSILE, sheet, frame, it, enemies, circle)
            }.sortedBy { it.raw }
            allocations(targets, circle + 2).map { encode(circle, it) }
        }
    }

    fun perform(
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        enemies: Set<ActorId>,
        key: String,
        combat: CombatEngine,
    ): CampaignBattleFrame {
        val (circle, darts) = decode(key)
        require(
            darts.size == circle + 2 &&
                darts.all {
                    casting.available(CampaignSpell.MAGIC_MISSILE, sheet, frame, it, enemies, circle)
                },
        )
        val payer = Trigger(sheet.hero, sheet.hero, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val action = combat.apply(frame.state, payer, Effect.SpendResource(Resource(Pool.ACTION)))
        val paid = combat.apply(action, payer, Effect.CastWithSlot(SpellCircle(circle)))
        val strike = WeaponStrike(DamageType.FORCE, DamageDice(DiceCount(1), DieSides(4)), null)
        val hits = mutableListOf<MissileHit>()
        val saves = mutableListOf<MissileSave>()
        var state = paid
        for (target in darts) {
            val trigger = payer.copy(target = target)
            val hit = combat.apply(state, trigger, Effect.DealDamage(strike, bonus = 1))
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

    private fun encode(circle: Int, darts: List<ActorId>) =
        "${CampaignSpell.MAGIC_MISSILE.name}:$circle:${darts.joinToString(",") { it.raw }}"

    private fun decode(key: String): Pair<Int, List<ActorId>> {
        val parts = key.split(':', limit = 3)
        require(parts.size == 3 && parts[0] == CampaignSpell.MAGIC_MISSILE.name)
        val circle = parts[1].toInt()
        require(circle in 1..9)
        return circle to parts[2].split(',').map(::ActorId)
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

internal fun missilePrompt(key: String, name: (String) -> String?, language: RuleLanguage): String? {
    val parts = key.split(':', limit = 3)
    if (parts.size != 3) return null
    val circle = parts[1].toIntOrNull()?.takeIf { it in 1..9 } ?: return null
    val darts = parts[2].split(',')
    if (darts.size != circle + 2) return null
    val allocation = darts.groupingBy { it }.eachCount().map { (id, count) ->
        val label = name(id) ?: return null
        "$label × $count"
    }.joinToString(", ")
    return when (language) {
        RuleLanguage.RU -> "Использовать действие и ячейку $circle-го круга для Волшебной стрелы ($allocation)?"
        RuleLanguage.EN -> "Spend an action and a level $circle slot on Magic Missile ($allocation)?"
    }
}
