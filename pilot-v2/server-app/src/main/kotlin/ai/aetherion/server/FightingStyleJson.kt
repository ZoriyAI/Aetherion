package ai.aetherion.server

import ai.aetherion.rules.CharacterSheetDefense
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.databind.DeserializationContext
import com.fasterxml.jackson.databind.JsonDeserializer
import com.fasterxml.jackson.databind.JsonMappingException
import com.fasterxml.jackson.databind.JsonNode

/** Absence remains absence in old sheets; present null is never a player choice. */
internal class CharacterSheetInputReader : JsonDeserializer<CharacterSheetInput>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): CharacterSheetInput = try {
        val node = context.readTree(parser)
        val required = setOf(
            "strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma", "classSkills", "background",
            "expertise", "armor", "shield", "defense", "order",
        )
        require(node.isObject && node.fieldNames().asSequence().toSet() - setOf("featureNames", "fightingStyle") == required)
        CharacterSheetInput(
            node.integer("strength"), node.integer("dexterity"), node.integer("constitution"),
            node.integer("intelligence"), node.integer("wisdom"), node.integer("charisma"),
            node.rows("classSkills").map { Skill.valueOf(it.text()) }, node.enum<CharacterSheetBackground>("background"),
            node.rows("expertise").map { Skill.valueOf(it.text()) }, node.optionalEnum<HeroArmor>("armor"),
            node.flag("shield"), node.enum<CharacterSheetDefense>("defense"), node.enum<CharacterSheetOrder>("order"),
            featureNames(node.get("featureNames")), node.get("fightingStyle")?.let { FightingStyle.valueOf(it.text()) },
        )
    } catch (invalid: IllegalArgumentException) {
        throw JsonMappingException.from(parser, "Invalid character sheet choices", invalid)
    }

    private fun featureNames(node: JsonNode?): Map<String, String>? {
        if (node == null || node.isNull) return null
        require(node.isObject)
        return node.fields().asSequence().associate { (key, value) -> key to value.text() }
    }
}

/** Keep the old fixed/rolled receipt shape while adding one explicit optional style. */
internal class LevelGainReader : JsonDeserializer<LevelGain>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): LevelGain = try {
        val node = context.readTree(parser)
        val optional = setOf("jackOfAllTrades", "bardExpertise", "scholar", "fightingStyle", "third", "fourth", "fifth")
        require(node.isObject && node.fieldNames().asSequence().toSet() - optional == setOf("face", "gain"))
        LevelGain(
            node.optionalInt("face"),
            node.integer("gain"),
            node.get("jackOfAllTrades")?.takeUnless { it.isNull }?.also { require(it.isBoolean) }?.booleanValue(),
            node.get("bardExpertise")?.takeUnless { it.isNull }?.also { require(it.isArray) }?.map { Skill.valueOf(it.text()) },
            node.get("scholar")?.takeUnless { it.isNull }?.let { Skill.valueOf(it.text()) },
            node.get("fightingStyle")?.let { FightingStyle.valueOf(it.text()) },
            node.get("third")?.let {
                require(it.isObject)
                trialJson.treeToValue(it, ThirdLevelGain::class.java)
            },
            fourth(node.get("fourth")),
            fifth(node.get("fifth")),
        )
    } catch (invalid: IllegalArgumentException) {
        throw JsonMappingException.from(parser, "Invalid advancement choices", invalid)
    }

    private fun fifth(node: JsonNode?): FifthLevelGain? {
        if (node == null) return null
        require(node.isObject && node.fieldNames().asSequence().toSet() == setOf("face", "gain"))
        return FifthLevelGain(node.optionalInt("face"), node.integer("gain"))
    }

    private fun fourth(node: JsonNode?): FourthLevelGain? {
        if (node == null) return null
        require(node.isObject && node.fieldNames().asSequence().toSet() == setOf("face", "gain", "abilities"))
        return FourthLevelGain(
            node.optionalInt("face"),
            node.integer("gain"),
            node.rows("abilities").map { CheckAbility.valueOf(it.text()) },
        )
    }
}
