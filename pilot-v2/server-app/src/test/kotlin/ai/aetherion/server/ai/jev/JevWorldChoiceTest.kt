package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions

/** Public synthetic pairs and provider envelope shared by the offline choice and boundary contracts. */
private val input = """{"locale":"EN","concept":"A city of living trees and careful natural magic","objects":[
    {"prototype":"class:WIZARD","meaning":"A learned arcane spellcaster","options":[
    {"name":"Scholar of Rings","description":"Studies arcane patterns in living wood."},
    {"name":"City Scholar","description":"Studies arcane patterns at a city college."}]},
    {"prototype":"item:STAFF","meaning":"A staff used as an arcane focus","options":[
    {"name":"Living Branch","description":"A shaped wooden arcane focus."},
    {"name":"Scholar Staff","description":"A simple wooden arcane focus."}]}]}""".toByteArray()

private fun response(body: ByteArray, pick: (String, JsonNode) -> String = { _, _ -> "alpha" }): ByteArray {
    val questions = trialJson.readTree(body).required("questions")
    val answers = questions.fields().asSequence().associate { (key, question) ->
        val choice = pick(key, question)
        key to mapOf(
            "type" to "choice",
            "choice" to choice,
            "confidence" to 0.95,
            "probabilities" to listOf("alpha", "beta", "abstain").associateWith { if (it == choice) 0.9 else 0.05 },
        )
    }
    return trialJson.writeValueAsBytes(mapOf("model" to "typesafe/jev-1.16-20261216", "answers" to answers))
}

/** Whole-pair mapping and per-object abstention, without any external provider calls. */
internal class JevWorldChoiceTest {
    @Test
    fun oneBatchPreservesPairsAndMapsNeutralOrderBackToExactLocalIndices() {
        var calls = 0
        val selections = jevWorldChoices(input) { body ->
            calls++
            val request = trialJson.readTree(body)
            assertEquals(JEV_MODEL, request.required("model").textValue())
            assertEquals(setOf("object_a", "object_b"), request.required("questions").fieldNames().asSequence().toSet())
            val objects = request.required("state").required("objects")
            response(body) { key, question ->
                assertEquals("choice", question.required("type").textValue())
                assertTrue(question.required("criteria").has("abstain"))
                val state = objects.required(key)
                assertEquals(if (key == "object_a") "class:WIZARD" else "item:STAFF", state.required("prototype").textValue())
                val expected = if (key == "object_a") "Scholar of Rings" else "Living Branch"
                val match = state.required("options").fields().asSequence().single { it.value.required("name").textValue() == expected }
                assertEquals(
                    if (key == "object_a") "Studies arcane patterns in living wood." else "A shaped wooden arcane focus.",
                    match.value.required("description").textValue(),
                )
                match.key
            }
        }
        assertEquals(listOf(0, 0), selections)
        assertEquals(1, calls)
    }

    @Test
    fun unrelatedUncertainAndObservedChoicesLeaveBaselineUntouched() {
        assertEquals(listOf(null, null), jevWorldChoices(input) { response(it) { _, _ -> "abstain" } })
        assertEquals(listOf(null, null), jevWorldChoices(input, "observe") { response(it) })
        for (mode in listOf("off", "ADVISE", "", null)) {
            assertEquals(listOf(null, null), jevWorldChoices(input, mode) { throw AssertionError("No transport in disabled mode") })
        }
        assertEquals(
            listOf(null, null),
            jevWorldChoices(input) {
                response(it).toString(Charsets.UTF_8).replace("0.95", "0.5").toByteArray()
            },
        )
        assertEquals(listOf(null, null), jevWorldChoices(input) { null })
        assertEquals(listOf(null, null), jevWorldChoices(input) { error("offline") })
    }

    @Test
    fun validPerObjectAbstentionDoesNotDiscardAnotherSupportedPair() {
        val selections = jevWorldChoices(input) { body ->
            response(body) { key, _ -> if (key == "object_a") "abstain" else "beta" }
        }
        assertEquals(null, selections[0])
        assertTrue(selections[1] in listOf(0, 1))
    }
}

/** Strict input, provider and private-profile boundaries for the same reusable selector. */
internal class JevWorldChoiceBoundaryTest {
    @Test
    fun invalidProviderEnvelopesFailClosedForTheWholeBatch() {
        val mutations: List<(ByteArray) -> ByteArray> = listOf(
            { it.toString(Charsets.UTF_8).replace("1216", "1217").toByteArray() },
            { it.toString(Charsets.UTF_8).replace("object_a", "object_c").toByteArray() },
            { it.toString(Charsets.UTF_8).replace("\"choice\":\"alpha\"", "\"choice\":\"gamma\"").toByteArray() },
            { it.toString(Charsets.UTF_8).replace("0.95", "1.2").toByteArray() },
            { it.toString(Charsets.UTF_8).replace("0.9", "\"0.9\"").toByteArray() },
            { it + it },
            { ByteArray(32769) },
            { raw -> trialJson.readTree(raw).also { (it.required("answers") as ObjectNode).remove("object_b") }.toString().toByteArray() },
        )
        for (mutate in mutations) assertEquals(listOf(null, null), jevWorldChoices(input) { mutate(response(it)) })
    }

    @Test
    fun rejectsInvalidOrSecretLikeInputsBeforeAnyTransport() {
        val text = input.toString(Charsets.UTF_8)
        val invalid = listOf(
            text.replace("\"EN\"", "\"fr\""),
            text.replace("class:WIZARD", "item:STAFF"),
            text.replace("Scholar of Rings", "api_key private"),
            text.replace("Scholar of Rings", "x".repeat(111)),
            text.replaceFirst("{", "{\"unknown\":true,"),
            text + text,
            text.replace("\"locale\":\"EN\"", "\"locale\":\"EN\",\"locale\":\"RU\""),
            text.replace("A learned arcane spellcaster", "x".repeat(401)),
        )
        for (value in invalid) {
            assertTrue(
                jevWorldChoices(value.toByteArray()) { throw AssertionError("Invalid input escaped") }.all {
                    it ==
                        null
                },
            )
        }
        assertEquals(emptyList<Int?>(), jevWorldChoices(ByteArray(32769)) { throw AssertionError() })
    }

    @Test
    fun existingEnabledSwitchAndPrivateProfileRemainAuthoritative(@TempDir dir: Path) {
        fun privateFile(path: Path, value: String): Path =
            Files.setPosixFilePermissions(Files.writeString(path, value), PosixFilePermissions.fromString("rw-------"))
        val key = privateFile(dir.resolve("game.key"), "sk-or-v1-" + "x".repeat(48))
        val path = dir.resolve("game.json")
        val enabled = """{"enabled":true,"model":"$JEV_MODEL","keyFile":"$key"}"""
        var calls = 0
        val send = { _: String, body: ByteArray ->
            calls++
            response(body)
        }
        privateFile(path, enabled)
        assertTrue(configuredWorldChoices(input, path.toString(), "advise", send).all { it != null })
        assertEquals(1, calls)
        for (profile in listOf(
            """{"enabled":false}""",
            enabled.replace(JEV_MODEL, "other"),
            enabled.replaceFirst("{", "{\"worldMode\":\"advise\","),
        )) {
            privateFile(path, profile)
            assertEquals(listOf(null, null), configuredWorldChoices(input, path.toString(), "advise", send))
        }
        assertEquals(1, calls)
        privateFile(path, enabled)
        assertEquals(listOf(null, null), configuredWorldChoices(input, path.toString(), "off", send))
        assertEquals(listOf(null, null), configuredWorldChoices(input, path.toString(), "observe", send))
        assertEquals(2, calls)
    }
}
