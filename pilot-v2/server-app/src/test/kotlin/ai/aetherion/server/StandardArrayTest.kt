package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class StandardArrayTest {
    private val fields = listOf("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")
    private val base = listOf(15, 14, 13, 12, 10, 8)
    private val eligible = mapOf(
        "ACOLYTE" to listOf(3, 4, 5),
        "CRIMINAL" to listOf(1, 2, 3),
        "SAGE" to listOf(2, 3, 4),
        "SOLDIER" to listOf(0, 1, 2),
    )

    private fun command(background: String = "SOLDIER", scores: List<Int> = base): ObjectNode = trialJson.createObjectNode().also { node ->
        node.put("background", background)
        node.set<JsonNode>("standardArray", trialJson.valueToTree(scores))
        fields.forEachIndexed { index, field -> node.put(field, scores[index]) }
    }

    private fun reject(node: ObjectNode) {
        val before = node.deepCopy()
        assertThrows(IllegalArgumentException::class.java) { StandardArray.validateAndRemove(node) }
        assertEquals(before, node)
    }

    @Test
    fun everyPermutationAcceptsAllSevenBackgroundBonusChoices() {
        permutations(base).forEach { scores ->
            checkBackgrounds(scores)
        }
    }

    private fun checkBackgrounds(scores: List<Int>) {
        eligible.forEach { (background, choices) ->
            val bonuses = choices.flatMap { two -> choices.filter { it != two }.map { one -> listOf(two, two, one) } }
            (bonuses + listOf(choices)).forEach { selection ->
                checkAllocation(scores, background, selection)
            }
        }
    }

    private fun checkAllocation(scores: List<Int>, background: String, selection: List<Int>) {
        val node = command(background, scores)
        selection.forEach { index -> node.put(fields[index], node.get(fields[index]).intValue() + 1) }
        StandardArray.validateAndRemove(node)
        assertFalse(node.has("standardArray"))
    }

    @Test
    fun malformedArraysCannotOptOutOfValidation() {
        listOf(
            "null", "{}", "15", "\"15\"", "[]", "[15,14,13,12,10]", "[15,14,13,12,10,8,8]",
            "[15,14,13,12,10,10]", "[10000,14,13,12,10,8]", "[15.0,14,13,12,10,8]",
            "[\"15\",14,13,12,10,8]", "[null,14,13,12,10,8]", "[true,14,13,12,10,8]",
            "[9999999999999999999999999,14,13,12,10,8]",
        ).forEach { raw -> reject(command().set("standardArray", trialJson.readTree(raw))) }
    }

    @Test
    fun allFinalScoresMustBePresentIntegralAndWithinRange() {
        fields.forEach { field ->
            reject(command().also { it.remove(field) })
            listOf(
                "null", "\"15\"", "15.0", "true", "{}", "[]", "10000", "-2147483648",
                "9999999999999999999999999",
            ).forEach { raw -> reject(command().set(field, trialJson.readTree(raw))) }
        }
    }

    @Test
    fun unknownAndAbsentBackgroundsAreRejected() {
        listOf("null", "\"UNKNOWN\"", "0", "{}").forEach { raw ->
            reject(command().set("background", trialJson.readTree(raw)))
        }
        reject(command().also { it.remove("background") })
    }

    @Test
    fun bonusMustBeExactlyTwoAndOneOrThreeOnesOnEligibleAbilities() {
        listOf(
            listOf(15, 14, 13, 12, 10, 8),
            listOf(18, 14, 13, 12, 10, 8),
            listOf(17, 16, 13, 12, 10, 8),
            listOf(17, 14, 13, 13, 10, 8),
            listOf(17, 16, 12, 12, 10, 8),
            listOf(16, 15, 13, 13, 10, 8),
        ).forEach { totals ->
            reject(command().also { node -> fields.forEachIndexed { index, field -> node.put(field, totals[index]) } })
        }
    }

    @Test
    fun legacyFinalScoresAreLeftExactlyAsSupplied() {
        val node = command().also {
            it.remove("standardArray")
            it.put("strength", 18)
        }
        val before = node.deepCopy()
        StandardArray.validateAndRemove(node)
        assertEquals(before, node)
    }

    private fun permutations(values: List<Int>): List<List<Int>> = if (values.isEmpty()) {
        listOf(emptyList())
    } else {
        values.flatMap { first -> permutations(values - first).map { listOf(first) + it } }
    }
}
