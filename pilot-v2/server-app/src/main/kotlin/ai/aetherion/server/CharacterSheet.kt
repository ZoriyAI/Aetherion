package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.modifier
import ai.aetherion.domain.proficiencyBonus
import ai.aetherion.rules.CharacterSheetDefense
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.HeroArmorRules
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.HeroSkills
import ai.aetherion.rules.Skill
import ai.aetherion.rules.SkillTraining

/** Projects level from earned receipt structure; [CharacterSheet] separately validates each receipt against the hero. */
internal fun levelFor(gain: LevelGain?) = CharacterLevel(
    when {
        gain == null -> 1
        gain.third == null -> 2
        else -> 3
    },
)

/**
 * Rebuilds validated character choices and earned [LevelGain] receipts into derived statistics and class eligibility.
 * Current wounds, spent resources and maximum-HP reductions belong to [ActorRuntimeState], not this immutable sheet.
 * World aliases never replace [basis] or [subclass] as rules identities.
 */
internal class CharacterSheet(
    val hero: ActorId,
    val basis: ClassBasis,
    val scores: AbilityScores,
    val background: CharacterSheetBackground,
    classSkills: Set<Skill>,
    expertise: Set<Skill>,
    val armor: HeroArmor?,
    val shield: Boolean,
    val defense: CharacterSheetDefense,
    val order: CharacterSheetOrder,
    armorTable: HeroArmorTable,
    val held: HeldWeapon? = null,
    val preparedCureWounds: Boolean = false,
    val trainedWeapons: Set<String> = emptySet(),
    val spells: Set<CampaignSpell> = emptySet(),
    gain: LevelGain? = null,
    val species: HeroSpecies? = null,
    selectedFightingStyle: FightingStyle? = null,
) {
    val fightingStyle: FightingStyle? = gain?.fightingStyle ?: selectedFightingStyle
    private val jackOfAllTrades = gain?.jackOfAllTrades == true
    private val bardExpertise = gain?.bardExpertise.orEmpty().toSet()
    private val scholar = gain?.scholar
    val level = levelFor(gain)
    val subclass = gain?.third?.subclass
    val hpPerLevel = if (species == HeroSpecies.DWARF) 1 else 0

    /** Derived by the shared domain [CharacterLevel] rule; saving throws and skills consume this same bonus. */
    val proficiencyBonus = level.proficiencyBonus()
    private val traits = CharacterSheetClassRules.forClass(basis)
    val classSkills = classSkills.toSet()
    val expertise = expertise.toSet()
    val proficientSkills = this.classSkills + background.skills
    val savingThrowProficiencies = traits.saves.toSet()
    val armorTraining = traits.armor + listOfNotNull(order.additionalArmor)
    val weaponTraining = if (order.martialWeapons) CharacterSheetWeaponTraining.ALL_MARTIAL else traits.weapons
    val toolGrants = traits.tools + background.tool
    val hitDie = traits.hitDie

    init {
        require(CheckAbility.entries.all { score(it) in 1..20 })
        require(this.classSkills.size == traits.skillCount && traits.skills.containsAll(this.classSkills))
        require(this.expertise.size == if (basis == ClassBasis.ROGUE) 2 else 0)
        require(proficientSkills.containsAll(this.expertise))
        require(order.basis == basis || (order == CharacterSheetOrder.NONE && basis !in setOf(ClassBasis.CLERIC, ClassBasis.DRUID)))
        require(defense != CharacterSheetDefense.BARBARIAN || basis == ClassBasis.BARBARIAN)
        require(defense != CharacterSheetDefense.MONK || basis == ClassBasis.MONK)
        require(!preparedCureWounds || canPrepareCure(basis))
        require(selectedFightingStyle == null || basis == ClassBasis.FIGHTER)
        gain?.validate(this)
    }

    /** Unreduced maximum implied by validated choices and receipts; rebuilding does not heal the runtime actor. */
    val maximumHp = HitPoints(hitDie.value + abilityModifier(CheckAbility.CON) + hpPerLevel + (gain?.gain ?: 0) + (gain?.third?.gain ?: 0))
    val armorProfile = HeroArmorRules.resolve(scores, armor, shield, armorTraining, defense, armorTable).let {
        it.copy(armorClass = ArmorClass(it.armorClass.value + fightingStyle.defenseBonus(armor) + draconicDefense(subclass)))
    }
    val armorClass get() = armorProfile.armorClass

    /** Selects a saved score and delegates its conversion to the domain [AbilityScore] numeric authority. */
    fun abilityModifier(ability: CheckAbility): Int = AbilityScore(score(ability)).modifier()

    /** Adds proficiency only for this class's recorded saving-throw training; never samples dice. */
    fun savingThrowBonus(ability: CheckAbility): Int = abilityModifier(ability) +
        if (ability in savingThrowProficiencies) proficiencyBonus else 0

    /** Builds the training snapshot; roll callers must still apply [CharacterSheetSkills.modifiers] to the actual test. */
    fun skills(): CharacterSheetSkills {
        val training = proficientSkills.associateWith {
            if (it in expertise || it in bardExpertise || it == scholar) SkillTraining.EXPERTISE else SkillTraining.PROFICIENT
        }
        val skills = HeroSkills(hero, level, scores, training, jackOfAllTrades)
        return CharacterSheetSkills(skills, order, abilityModifier(CheckAbility.WIS), armorProfile)
    }

    /** The caller supplies current HP when restoring: building a sheet never heals an existing actor. */
    fun actorState(currentHp: HitPoints): ActorState {
        require(currentHp.value <= maximumHp.value)
        return ActorState(hero, currentHp, maximumHp)
    }

    private fun score(ability: CheckAbility): Int = when (ability) {
        CheckAbility.STR -> scores.strength.value
        CheckAbility.DEX -> scores.dexterity.value
        CheckAbility.CON -> scores.constitution.value
        CheckAbility.INT -> scores.intelligence.value
        CheckAbility.WIS -> scores.wisdom.value
        CheckAbility.CHA -> scores.charisma.value
    }

    companion object {
        /** Checks the admitted campaign spell tradition only; actual preparation and casting still require their own validation. */
        fun canPrepareCure(basis: ClassBasis): Boolean = campaignCureTradition(basis) != null
    }
}
