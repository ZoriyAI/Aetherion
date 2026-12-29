package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmorTable

internal fun thirdMagicGain(basis: ClassBasis): LevelGain {
    val first = growthSheet(basis)
    val gain = LevelGain.fixedGain(first)
    val secondGain = LevelGain(null, gain)
    val second = growthSheet(basis, secondGain)
    val third = ThirdLevelGain.award(second, HeroSubclass.forClass(basis), false, DicePort { error("No level roll") })
    return secondGain.copy(third = third)
}

internal fun thirdMagicSheet(basis: ClassBasis): CharacterSheet = growthSheet(basis, thirdMagicGain(basis))

internal fun CampaignCastingFixtureTest.thirdCaster(
    basis: ClassBasis,
    spell: CampaignSpell,
    preparedCure: Boolean = false,
): CharacterSheet = characterInput(basis).copy(armor = null, shield = false, intelligence = 14, wisdom = 18, charisma = 16).build(
    TrialHero("p1", "Third level caster", basis, "Any setting"),
    HeroArmorTable.load(catalog),
    preparedCureWounds = preparedCure,
    spells = setOf(spell),
    gain = thirdMagicGain(basis),
)

internal fun CampaignCastingFixtureTest.thirdFrame(sheet: CharacterSheet): CampaignBattleFrame =
    frame(sheet).withUnit(ActorRuntimeState.fresh(sheet).toCombatant(sheet))
