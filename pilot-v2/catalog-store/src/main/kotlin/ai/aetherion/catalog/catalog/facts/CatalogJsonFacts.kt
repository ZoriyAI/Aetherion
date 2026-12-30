package ai.aetherion.catalog

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.json.JsonMapper
import java.sql.ResultSet

internal object CatalogJsonFacts {
    private val mapper = JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build()

    fun node(raw: String): JsonNode = requireNotNull(mapper.readTree(raw))

    fun strings(raw: String?): List<String>? = raw?.let { text ->
        val array = node(text)
        require(array.isArray)
        array.map { value ->
            require(value.isTextual)
            value.textValue()
        }
    }

    fun abilities(raw: String?): AbilityScores? = raw?.let { text ->
        val data = node(text)
        require(data.isObject && data.fieldNames().asSequence().toSet() == setOf("str", "dex", "con", "int", "wis", "cha"))
        fun score(key: String): AbilityScore = data.required(key).let {
            require(it.isInt)
            AbilityScore(it.intValue())
        }
        AbilityScores(score("str"), score("dex"), score("con"), score("int"), score("wis"), score("cha"))
    }

    fun actions(raw: String?): List<ReviewedActionText>? = raw?.let { text ->
        val data = node(text)
        require(data.isArray)
        data.map { action ->
            require(action.isObject && action.fieldNames().asSequence().toSet() == setOf("name", "desc"))
            val name = action.required("name").also { require(it.isTextual) }.textValue()
            val description = action.required("desc").also { require(it.isTextual) }.textValue()
            ReviewedActionText(name, description)
        }
    }
}

internal fun ResultSet.nullableInt(column: String): Int? = getInt(column).let { if (wasNull()) null else it }

internal fun ResultSet.nullableLong(column: String): Long? = getLong(column).let { if (wasNull()) null else it }

internal fun ResultSet.nullableDouble(column: String): Double? = getDouble(column).let { if (wasNull()) null else it }

internal fun ResultSet.nullableBoolean(column: String): Boolean? = nullableInt(column)?.let {
    require(it in 0..1) { "Invalid catalog boolean: $column" }
    it == 1
}

internal inline fun <reified T : Enum<T>> catalogEnum(raw: String?): T? = raw?.let { enumValueOf<T>(it.uppercase()) }

internal inline fun <reified T : Enum<T>> catalogEnumSet(raw: String?): Set<T>? = CatalogJsonFacts.strings(raw)?.let { values ->
    val typed = values.map { enumValueOf<T>(it.uppercase()) }.toSet()
    require(typed.size == values.size) { "Repeated catalog identifier" }
    typed
}
