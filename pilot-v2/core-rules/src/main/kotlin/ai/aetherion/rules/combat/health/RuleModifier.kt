package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId

interface RuleModifier {
    val id: ModifierId

    fun modifyMaxHp(level: CharacterLevel, base: HitPoints): HitPoints
}

object DwarvenToughnessModifier : RuleModifier {
    override val id = ModifierId("species:dwarf:toughness")

    override fun modifyMaxHp(level: CharacterLevel, base: HitPoints) = HitPoints(base.value + level.value)
}

class CharacterHealth(modifiers: List<RuleModifier>) {
    private val registered = modifiers.associateBy { it.id }

    init {
        require(registered.size == modifiers.size)
    }

    fun maximum(level: CharacterLevel, base: HitPoints, traits: Set<ModifierId>): HitPoints {
        require(registered.keys.containsAll(traits))
        return registered.values.filter { it.id in traits }.fold(base) { health, modifier -> modifier.modifyMaxHp(level, health) }
    }
}
