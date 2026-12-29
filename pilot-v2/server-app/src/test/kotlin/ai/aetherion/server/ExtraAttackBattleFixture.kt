package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource

/**
 * Validated fixed-HP receipts and deliberately unarmored, shield-free heroes for Attack-action checks.
 * Armor-specific disadvantage is covered separately; this fixture keeps each supplied natural1 to one miss roll
 * and admits Monk Martial Arts and the longsword's Versatile grip without changing their real eligibility rules.
 */
internal abstract class ExtraAttackBattleFixture : PartyBattleActionsFixture() {
    protected fun fifth(basis: ClassBasis, held: HeldWeapon? = null): CharacterSheet {
        val input = characterInput(basis).copy(strength = 10, dexterity = 10, constitution = 14, armor = null, shield = false)
        fun build(gain: LevelGain? = null) = input.build(
            TrialHero("p1", "Unrelated participant", basis, "Another world"),
            HeroArmorTable.load(catalog),
            held = held,
            trainedWeapons = held?.let { setOf(it.id) }.orEmpty(),
            gain = gain,
        )
        val noDice = DicePort { error("Fixed HP must not roll") }
        val second = LevelGain.award(build(), false, noDice)
        val third = second.copy(third = ThirdLevelGain.award(build(second), HeroSubclass.forClass(basis), false, noDice))
        val fourth = third.copy(
            fourth = FourthLevelGain.award(build(third), listOf(CheckAbility.STR, CheckAbility.STR), false, noDice),
        )
        return build(fourth.copy(fifth = FifthLevelGain.award(build(fourth), false, noDice)))
    }

    protected fun eligible(basis: ClassBasis) = basis in setOf(
        ClassBasis.BARBARIAN,
        ClassBasis.FIGHTER,
        ClassBasis.MONK,
        ClassBasis.PALADIN,
        ClassBasis.RANGER,
    )

    protected fun left(frame: CampaignBattleFrame, pool: Pool) =
        frame.state.fighters.getValue(frame.order.current).resources.getValue(Resource(pool)).left

    protected fun legal(outcome: BattleOutcome) = outcome.view.getValue("legal") as List<*>
}
