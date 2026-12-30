package ai.aetherion.server

import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.json.JsonMapper

internal val snapshotJson = JsonMapper.builder()
    .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
    .build()

internal fun JsonNode.fieldsExactly(vararg names: String) {
    require(isObject && fieldNames().asSequence().toSet() == names.toSet()) { "Invalid snapshot fields" }
}

internal fun JsonNode.text(): String = also { require(it.isTextual) }.textValue()
internal fun JsonNode.text(field: String): String = required(field).text()
internal fun JsonNode.optionalText(field: String): String? = required(field).takeUnless { it.isNull }?.text()
internal fun JsonNode.integer(): Int = also { require(it.isInt) }.intValue()
internal fun JsonNode.integer(field: String): Int = required(field).integer()
internal fun JsonNode.optionalInt(field: String): Int? = required(field).takeUnless { it.isNull }?.integer()
internal fun JsonNode.flag(field: String): Boolean = required(field).also { require(it.isBoolean) }.booleanValue()
internal fun JsonNode.rows(field: String): List<JsonNode> = required(field).also { require(it.isArray) }.toList()
internal fun JsonNode.long(field: String): Long = required(field).also { require(it.isIntegralNumber && it.canConvertToLong()) }.longValue()
internal inline fun <reified T : Enum<T>> JsonNode.enum(field: String): T = enumValueOf(text(field))
internal inline fun <reified T : Enum<T>> JsonNode.optionalEnum(field: String): T? = optionalText(field)?.let { enumValueOf<T>(it) }
