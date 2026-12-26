package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Condition
import ai.aetherion.domain.DailyResistance
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.FireCone
import ai.aetherion.domain.MonsterTraits
import com.fasterxml.jackson.databind.JsonNode

/** SRD 5.2.1. Only the explicit supplement grants traits. Raw names and action text never do. */
internal object ReviewedTraits {
    private val entries = run {
        val text = requireNotNull(javaClass.getResource("/reviewed-traits.json")).readText()
        val root = CatalogJsonFacts.node(text)
        require(root.isObject && !root.isEmpty)
        root.properties().associate { (key, value) -> BlueprintId(key) to read(value) }
    }

    fun lookup(key: BlueprintId) = entries[key] ?: MonsterTraits()

    private fun read(row: JsonNode): MonsterTraits {
        require(row.number("page") > 0)
        val fields = setOf("page", "damage", "conditions", "bloodiedFrenzy", "fireCone", "legendary", "resist", "vulnerable")
        require(row.properties().all { it.key in fields })
        return MonsterTraits(
            row.keys<DamageType>("damage"),
            row.keys<Condition>("conditions"),
            row.get("bloodiedFrenzy")?.also { require(it.isBoolean) }?.booleanValue() ?: false,
            row.get("fireCone")?.let {
                require(it.size() == 4)
                FireCone(Feet(it.number("feet")), DifficultyClass(it.number("dc")), DiceCount(it.number("d6")), it.number("rechargeFrom"))
            },
            row.get("legendary")?.let {
                require(it.size() == 2)
                DailyResistance(it.number("normal"), it.number("lair"))
            },
            row.keys<DamageType>("resist"),
            row.keys<DamageType>("vulnerable"),
        )
    }

    private fun JsonNode.number(name: String) = required(name).also { require(it.isInt) }.intValue()

    private inline fun <reified T : Enum<T>> JsonNode.keys(name: String): Set<T> {
        val values = get(name) ?: return emptySet()
        require(values.isArray)
        return values.map { enumValueOf<T>(requireNotNull(it.textValue())) }.toSet().also { require(it.size == values.size()) }
    }
}
