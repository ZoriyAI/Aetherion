package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class PointBuyTest {
    private val fields = listOf("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")
    private val eligible = mapOf(
        "ACOLYTE" to listOf(3, 4, 5),
        "CRIMINAL" to listOf(1, 2, 3),
        "SAGE" to listOf(2, 3, 4),
        "SOLDIER" to listOf(0, 1, 2),
    )

    private fun command(scores: List<Int> = listOf(15, 14, 13, 12, 10, 8), background: String = "SOLDIER"): ObjectNode =
        trialJson.createObjectNode().also { node ->
            node.put("background", background)
            node.set<JsonNode>("pointBuy", trialJson.valueToTree(scores))
            fields.forEachIndexed { index, field -> node.put(field, scores[index]) }
            val choices = eligible.getValue(background)
            node.put(fields[choices[0]], scores[choices[0]] + 2)
            node.put(fields[choices[1]], scores[choices[1]] + 1)
        }

    private fun reject(node: ObjectNode) {
        val before = node.deepCopy()
        assertThrows(IllegalArgumentException::class.java) { StandardArray.validateAndRemove(node) }
        assertEquals(before, node)
    }

    @Test
    fun acceptsDifferentTwentySevenPointDistributionsAndEveryBackgroundBonusChoice() {
        listOf(
            listOf(15, 15, 15, 8, 8, 8),
            listOf(8, 8, 8, 15, 15, 15),
            listOf(13, 13, 13, 12, 12, 12),
            listOf(15, 14, 13, 12, 10, 8),
            listOf(14, 14, 14, 11, 10, 9),
        ).forEach { scores ->
            checkBackgrounds(scores)
        }
    }

    private fun checkBackgrounds(scores: List<Int>) {
        eligible.forEach { (background, choices) ->
            val bonuses = choices.flatMap { two -> choices.filter { it != two }.map { one -> listOf(two, two, one) } }
            (bonuses + listOf(choices)).forEach { bonus ->
                checkAllocation(scores, background, bonus)
            }
        }
    }

    private fun checkAllocation(scores: List<Int>, background: String, bonus: List<Int>) {
        val node = command(scores, background)
        fields.forEachIndexed { index, field -> node.put(field, scores[index] + bonus.count { it == index }) }
        StandardArray.validateAndRemove(node)
        assertFalse(node.has("pointBuy"))
    }

    @Test
    fun budgetMustBeExactlyTwentySevenWithNonlinearFourteenAndFifteenCosts() {
        listOf(
            listOf(15, 14, 13, 12, 9, 8),
            listOf(15, 14, 13, 13, 10, 8),
            listOf(15, 15, 15, 15, 15, 15),
            listOf(8, 8, 8, 8, 8, 8),
            listOf(15, 15, 15, 15, 11, 8),
            listOf(14, 14, 14, 14, 14, 8),
        ).forEach { reject(command(it)) }
    }

    @Test
    fun everyBaseValueMustBeAnIntegerBetweenEightAndFifteen() {
        listOf(
            "null", "{}", "27", "\"27\"", "[]", "[15,14,13,12,10]", "[15,14,13,12,10,8,8]",
            "[16,14,13,12,10,8]", "[15,14,13,12,10,7]", "[10000,14,13,12,10,8]",
            "[15.0,14,13,12,10,8]", "[\"15\",14,13,12,10,8]", "[null,14,13,12,10,8]",
            "[true,14,13,12,10,8]", "[9999999999999999999999999,14,13,12,10,8]",
        ).forEach { raw -> reject(command().set("pointBuy", trialJson.readTree(raw))) }
    }

    @Test
    fun modesAreMutuallyExclusiveEvenWhenOneIsExplicitNull() {
        listOf("null", "[15,14,13,12,10,8]").forEach { raw ->
            reject(command().set("standardArray", trialJson.readTree(raw)))
        }
    }

    @Test
    fun pointBuyAlsoRequiresStrictFinalValuesAndLegalBackgroundIncreases() {
        fields.forEach { field ->
            reject(command().also { it.remove(field) })
            listOf("null", "\"17\"", "17.0", "10000", "-2147483648").forEach { raw ->
                reject(command().set(field, trialJson.readTree(raw)))
            }
        }
        reject(command().put("strength", 18))
        reject(command().put("strength", 16).put("charisma", 9))
        reject(command().put("background", "UNKNOWN"))
        reject(command().putNull("background"))
    }
}
