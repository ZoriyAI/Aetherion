package ai.aetherion.server

import ai.aetherion.domain.DieSides
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.HeroArmorCategory
import ai.aetherion.rules.Skill

internal data class CharacterSheetClassTraits(
    val hitDie: DieSides,
    val saves: Set<CheckAbility>,
    val skillCount: Int,
    val skills: Set<Skill>,
    val armor: Set<HeroArmorCategory>,
    val weapons: CharacterSheetWeaponTraining,
    val tools: Set<CharacterSheetTool> = emptySet(),
)

/** The twelve level-one core-traits tables, SRD 5.2.1 pp.28–77; no progression or subclass inference. */
private val light = setOf(HeroArmorCategory.LIGHT)
private val medium = light + setOf(HeroArmorCategory.MEDIUM, HeroArmorCategory.SHIELD)
private val heavy = medium + HeroArmorCategory.HEAVY
private val simple = CharacterSheetWeaponTraining.SIMPLE
private val martial = CharacterSheetWeaponTraining.ALL_MARTIAL
private val rows = mapOf(
    ClassBasis.BARBARIAN to traits(
        12,
        CheckAbility.STR,
        CheckAbility.CON,
        2,
        setOf(Skill.ANIMAL_HANDLING, Skill.ATHLETICS, Skill.INTIMIDATION, Skill.NATURE, Skill.PERCEPTION, Skill.SURVIVAL),
        medium,
        martial,
    ),
    ClassBasis.BARD to traits(
        8,
        CheckAbility.DEX,
        CheckAbility.CHA,
        3,
        Skill.entries.toSet(),
        light,
        simple,
        setOf(CharacterSheetTool.THREE_MUSICAL_INSTRUMENTS_CHOICE),
    ),
    ClassBasis.CLERIC to traits(
        8,
        CheckAbility.WIS,
        CheckAbility.CHA,
        2,
        setOf(Skill.HISTORY, Skill.INSIGHT, Skill.MEDICINE, Skill.PERSUASION, Skill.RELIGION),
        medium,
        simple,
    ),
    ClassBasis.DRUID to traits(
        8,
        CheckAbility.INT,
        CheckAbility.WIS,
        2,
        setOf(
            Skill.ANIMAL_HANDLING,
            Skill.ARCANA,
            Skill.INSIGHT,
            Skill.MEDICINE,
            Skill.NATURE,
            Skill.PERCEPTION,
            Skill.RELIGION,
            Skill.SURVIVAL,
        ),
        light + HeroArmorCategory.SHIELD,
        simple,
        setOf(CharacterSheetTool.HERBALISM_KIT),
    ),
    ClassBasis.FIGHTER to traits(
        10,
        CheckAbility.STR,
        CheckAbility.CON,
        2,
        setOf(
            Skill.ACROBATICS,
            Skill.ANIMAL_HANDLING,
            Skill.ATHLETICS,
            Skill.HISTORY,
            Skill.INSIGHT,
            Skill.INTIMIDATION,
            Skill.PERSUASION,
            Skill.PERCEPTION,
            Skill.SURVIVAL,
        ),
        heavy,
        martial,
    ),
    ClassBasis.MONK to traits(
        8,
        CheckAbility.STR,
        CheckAbility.DEX,
        2,
        setOf(Skill.ACROBATICS, Skill.ATHLETICS, Skill.HISTORY, Skill.INSIGHT, Skill.RELIGION, Skill.STEALTH),
        emptySet(),
        CharacterSheetWeaponTraining.LIGHT_MARTIAL,
        setOf(CharacterSheetTool.ARTISANS_TOOLS_OR_MUSICAL_INSTRUMENT_CHOICE),
    ),
    ClassBasis.PALADIN to traits(
        10,
        CheckAbility.WIS,
        CheckAbility.CHA,
        2,
        setOf(Skill.ATHLETICS, Skill.INSIGHT, Skill.INTIMIDATION, Skill.MEDICINE, Skill.PERSUASION, Skill.RELIGION),
        heavy,
        martial,
    ),
    ClassBasis.RANGER to traits(
        10,
        CheckAbility.STR,
        CheckAbility.DEX,
        3,
        setOf(
            Skill.ANIMAL_HANDLING,
            Skill.ATHLETICS,
            Skill.INSIGHT,
            Skill.INVESTIGATION,
            Skill.NATURE,
            Skill.PERCEPTION,
            Skill.STEALTH,
            Skill.SURVIVAL,
        ),
        medium,
        martial,
    ),
    ClassBasis.ROGUE to traits(
        8,
        CheckAbility.DEX,
        CheckAbility.INT,
        4,
        setOf(
            Skill.ACROBATICS,
            Skill.ATHLETICS,
            Skill.DECEPTION,
            Skill.INSIGHT,
            Skill.INTIMIDATION,
            Skill.INVESTIGATION,
            Skill.PERCEPTION,
            Skill.PERSUASION,
            Skill.SLEIGHT_OF_HAND,
            Skill.STEALTH,
        ),
        light,
        CharacterSheetWeaponTraining.FINESSE_OR_LIGHT_MARTIAL,
        setOf(CharacterSheetTool.THIEVES_TOOLS),
    ),
    ClassBasis.SORCERER to traits(
        6,
        CheckAbility.CON,
        CheckAbility.CHA,
        2,
        setOf(Skill.ARCANA, Skill.DECEPTION, Skill.INSIGHT, Skill.INTIMIDATION, Skill.PERSUASION, Skill.RELIGION),
        emptySet(),
        simple,
    ),
    ClassBasis.WARLOCK to traits(
        8,
        CheckAbility.WIS,
        CheckAbility.CHA,
        2,
        setOf(Skill.ARCANA, Skill.DECEPTION, Skill.HISTORY, Skill.INTIMIDATION, Skill.INVESTIGATION, Skill.NATURE, Skill.RELIGION),
        light,
        simple,
    ),
    ClassBasis.WIZARD to traits(
        6,
        CheckAbility.INT,
        CheckAbility.WIS,
        2,
        setOf(Skill.ARCANA, Skill.HISTORY, Skill.INSIGHT, Skill.INVESTIGATION, Skill.MEDICINE, Skill.NATURE, Skill.RELIGION),
        emptySet(),
        simple,
    ),
)

internal object CharacterSheetClassRules {
    fun forClass(basis: ClassBasis): CharacterSheetClassTraits = rows.getValue(basis)
}

private fun traits(
    die: Int,
    firstSave: CheckAbility,
    secondSave: CheckAbility,
    count: Int,
    skills: Set<Skill>,
    armor: Set<HeroArmorCategory>,
    weapons: CharacterSheetWeaponTraining,
    tools: Set<CharacterSheetTool> = emptySet(),
) = CharacterSheetClassTraits(DieSides(die), setOf(firstSave, secondSave), count, skills, armor, weapons, tools)
