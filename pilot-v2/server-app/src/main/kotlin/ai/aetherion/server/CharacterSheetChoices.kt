package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.HeroArmorCategory
import ai.aetherion.rules.Skill

/** Fixed background skill grants, not an implementation claim for their feats. SRD p.83. */
internal enum class CharacterSheetBackground(val skills: Set<Skill>, val tool: CharacterSheetTool) {
    ACOLYTE(setOf(Skill.INSIGHT, Skill.RELIGION), CharacterSheetTool.CALLIGRAPHERS_SUPPLIES),
    CRIMINAL(setOf(Skill.SLEIGHT_OF_HAND, Skill.STEALTH), CharacterSheetTool.THIEVES_TOOLS),
    SAGE(setOf(Skill.ARCANA, Skill.HISTORY), CharacterSheetTool.CALLIGRAPHERS_SUPPLIES),
    SOLDIER(setOf(Skill.ATHLETICS, Skill.INTIMIDATION), CharacterSheetTool.GAMING_SET_CHOICE),
}

internal enum class CharacterSheetTool {
    CALLIGRAPHERS_SUPPLIES,
    THIEVES_TOOLS,
    GAMING_SET_CHOICE,
    HERBALISM_KIT,
    THREE_MUSICAL_INSTRUMENTS_CHOICE,
    ARTISANS_TOOLS_OR_MUSICAL_INSTRUMENT_CHOICE,
}

internal enum class CharacterSheetOrder(
    val basis: ClassBasis?,
    val additionalArmor: HeroArmorCategory?,
    val martialWeapons: Boolean,
    val intelligenceSkills: Set<Skill>,
) {
    NONE(null, null, false, emptySet()),
    PROTECTOR(ClassBasis.CLERIC, HeroArmorCategory.HEAVY, true, emptySet()),
    THAUMATURGE(ClassBasis.CLERIC, null, false, setOf(Skill.ARCANA, Skill.RELIGION)),
    WARDEN(ClassBasis.DRUID, HeroArmorCategory.MEDIUM, true, emptySet()),
    MAGICIAN(ClassBasis.DRUID, null, false, setOf(Skill.ARCANA, Skill.NATURE)),
    ;

    fun skillBonus(skill: Skill, ability: CheckAbility, wisdom: Int): Int =
        if (ability == CheckAbility.INT && skill in intelligenceSkills) maxOf(1, wisdom) else 0
}

/** Only the simple/martial category and mechanical properties matter; labels never grant proficiency. */
internal enum class CharacterSheetWeaponTraining {
    SIMPLE,
    ALL_MARTIAL,
    LIGHT_MARTIAL,
    FINESSE_OR_LIGHT_MARTIAL,
    ;

    fun proficient(simple: Boolean, light: Boolean, finesse: Boolean): Boolean = simple ||
        when (this) {
            SIMPLE -> false
            ALL_MARTIAL -> true
            LIGHT_MARTIAL -> light
            FINESSE_OR_LIGHT_MARTIAL -> finesse || light
        }
}
