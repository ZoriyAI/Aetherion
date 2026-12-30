package ai.aetherion.server

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.HitPoints
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.HeroArmorTable

internal abstract class PartyWeaponMasteryFixture : PartyBattleActionsFixture() {
    protected fun armed(kind: String, trained: Boolean = true, strength: Int = 10): CharacterSheet {
        val held = HeldWeapon("p1", "item:" + "d".repeat(32), "weapon:$kind", "STR")
        return characterInput(ClassBasis.FIGHTER).copy(strength = strength, dexterity = 10, constitution = 20).build(
            TrialHero("p1", "Another participant", ClassBasis.FIGHTER, "Unrelated world"),
            HeroArmorTable.load(catalog),
            held,
            trainedWeapons = if (trained) setOf(held.id) else emptySet(),
        )
    }

    protected fun temporary(unit: Combatant, points: Int): Combatant {
        val actor = unit.actor
        return unit.tweaked(
            actor = ActorStateCodec.restore(actor.id, actor.hp, actor.maxHp, HitPoints(points), actor.activeConcentrations, actor.slots),
        )
    }
}
