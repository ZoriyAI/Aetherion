package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** Command-only provenance. Existing saved final scores remain unchanged. SRD 5.2 pp.22,83. */
internal object StandardArray {
    private val fields = listOf("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")
    private val values = listOf(8, 10, 12, 13, 14, 15)
    private val costs = listOf(0, 1, 2, 3, 4, 5, 7, 9)

    fun validateAndRemove(input: ObjectNode) {
        val modes = listOf("standardArray", "pointBuy").filter { input.has(it) }
        if (modes.isEmpty()) return
        require(modes.size == 1)
        val mode = modes.single()
        val array = requireNotNull(input.get(mode))
        require(array.isArray && array.size() == fields.size)
        val initial = array.map { integer(it) }
        if (mode == "standardArray") {
            require(initial.sorted() == values)
        } else {
            require(initial.all { it in 8..15 })
            require(initial.sumOf { costs[it - 8] } == 27)
        }
        validateBackground(input, initial)
        input.remove(mode)
    }

    private fun validateBackground(input: ObjectNode, initial: List<Int>) {
        val background = requireNotNull(CharacterSheetBackground.entries.singleOrNull { it.name == input.get("background")?.textValue() })
        val eligible = when (background) {
            CharacterSheetBackground.ACOLYTE -> setOf(3, 4, 5)
            CharacterSheetBackground.CRIMINAL -> setOf(1, 2, 3)
            CharacterSheetBackground.SAGE -> setOf(2, 3, 4)
            CharacterSheetBackground.SOLDIER -> setOf(0, 1, 2)
        }
        val final = fields.map { integer(input.get(it)) }
        require(final.all { it in 1..20 })
        val increases = final.zip(initial) { total, base -> total - base }
        require(increases.indices.all { it in eligible || increases[it] == 0 })
        require(increases.sorted() in listOf(listOf(0, 0, 0, 0, 1, 2), listOf(0, 0, 0, 1, 1, 1)))
    }

    private fun integer(value: JsonNode?): Int {
        require(value != null && value.isIntegralNumber && value.canConvertToInt())
        return value.intValue()
    }
}
