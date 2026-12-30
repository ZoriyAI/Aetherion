package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.WeaponStrike

internal object SneakAttackFixture {
    private val f = TimedMasteryFixture
    val rogue = f.first
    val ally = f.second
    val target = f.target
    val trigger = f.trigger(rogue, target)
    val feature = SneakAttack(1, setOf(ally))
    val strike = WeaponStrike(DamageType.PIERCING, null, 1)

    fun state() = f.start(f.state(), rogue)
    fun engine(vararg faces: Int) = f.engine(*faces)
    fun hit(state: CombatState = state(), vararg faces: Int) =
        f.attack(state, rogue, target, *(if (faces.isEmpty()) intArrayOf(15) else faces))
    fun modify(state: CombatState, vararg effects: Modifier): CombatState {
        val unit = state.fighters.getValue(rogue)
        return state.replace(unit.copy(modifiers = effects.mapIndexed { index, value -> ModifierId("sneak-$index") to value }.toMap()))
    }
    fun damage(feature: SneakAttack? = this.feature) = Effect.DealDamage(strike, result = DamageBasis.ATTACK, sneak = feature)
    fun start(state: CombatState, actor: ai.aetherion.domain.ActorId) = f.start(state, actor)
}
