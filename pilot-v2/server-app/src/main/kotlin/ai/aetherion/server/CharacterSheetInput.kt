package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActorId
import ai.aetherion.rules.CharacterSheetDefense
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.annotation.JsonInclude
import com.fasterxml.jackson.annotation.JsonProperty
import com.fasterxml.jackson.databind.annotation.JsonDeserialize

/** Explicit final scores and player choices. No generated or preferred character is supplied. */
@JvmRecord
@JsonDeserialize(using = CharacterSheetInputReader::class)
internal data class CharacterSheetInput(
    @param:JsonProperty(required = true) val strength: Int,
    @param:JsonProperty(required = true) val dexterity: Int,
    @param:JsonProperty(required = true) val constitution: Int,
    @param:JsonProperty(required = true) val intelligence: Int,
    @param:JsonProperty(required = true) val wisdom: Int,
    @param:JsonProperty(required = true) val charisma: Int,
    @param:JsonProperty(required = true) val classSkills: List<Skill>,
    @param:JsonProperty(required = true) val background: CharacterSheetBackground,
    @param:JsonProperty(required = true) val expertise: List<Skill>,
    @param:JsonProperty(required = true) val armor: HeroArmor?,
    @param:JsonProperty(required = true) val shield: Boolean,
    @param:JsonProperty(required = true) val defense: CharacterSheetDefense,
    @param:JsonProperty(required = true) val order: CharacterSheetOrder,
    val featureNames: Map<String, String>? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val fightingStyle: FightingStyle? = null,
) {
    /** The phone sees earned scores. The original creation record stays untouched for replay. */
    fun project(sheet: CharacterSheet): CharacterSheetInput = with(sheet.scores) {
        this@CharacterSheetInput.copy(
            strength = strength.value,
            dexterity = dexterity.value,
            constitution = constitution.value,
            intelligence = intelligence.value,
            wisdom = wisdom.value,
            charisma = charisma.value,
            fightingStyle = sheet.fightingStyle,
        )
    }

    fun build(
        hero: TrialHero,
        table: HeroArmorTable,
        held: HeldWeapon? = null,
        preparedCureWounds: Boolean = false,
        trainedWeapons: Set<String> = emptySet(),
        spells: Set<CampaignSpell> = emptySet(),
        gain: LevelGain? = null,
    ): CharacterSheet {
        require(classSkills.distinct().size == classSkills.size && expertise.distinct().size == expertise.size)
        val scores = AbilityScores(
            AbilityScore(strength),
            AbilityScore(dexterity),
            AbilityScore(constitution),
            AbilityScore(intelligence),
            AbilityScore(wisdom),
            AbilityScore(charisma),
        )
        return CharacterSheet(
            ActorId(
                hero.seat,
            ),
            hero.basis, scores, background, classSkills.toSet(), expertise.toSet(), armor, shield, defense, order, table, held,
            preparedCureWounds, trainedWeapons, spells, gain, hero.species, fightingStyle,
        )
    }
}
