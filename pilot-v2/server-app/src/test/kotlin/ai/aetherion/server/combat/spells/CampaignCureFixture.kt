package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmor

internal abstract class CampaignCureFixture : CombatFixture() {
    protected val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )

    protected fun cureSheet(
        basis: ClassBasis = ClassBasis.BARD,
        prepared: Boolean = true,
        shield: Boolean = false,
        held: HeldWeapon? = null,
        armor: HeroArmor? = null,
    ): CharacterSheet = characterInput(basis).copy(
        strength = 10,
        dexterity = 10,
        constitution = 20,
        charisma = 16,
        wisdom = 18,
        armor = armor,
        shield = shield,
    ).build(TrialHero("p1", "Механик звёздного порта", basis, "Образ без изменения правил"), battle.armorTable, held, prepared)

    protected fun begin(sheet: CharacterSheet, actor: ActorRuntimeState = ActorRuntimeState.fresh(sheet)): BattleOutcome {
        faces.addAll(listOf(20, 1))
        return battle.start(sheet, actor, 30)
    }

    protected fun BattleOutcome.canCure() = BattleOrder.CURE_SELF.name in (view["legal"] as List<*>)
}
