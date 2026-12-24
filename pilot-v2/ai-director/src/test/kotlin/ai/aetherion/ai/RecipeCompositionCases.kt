package ai.aetherion.ai

import com.fasterxml.jackson.databind.node.ObjectNode

internal object RecipeCompositionCases {
    fun all(): List<Pair<String, (ObjectNode) -> Unit>> = firstCases() + secondCases()

    private fun firstCases(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "empty parts" to {
            add(it, """{"type":"MaterialPartsComponent","parts":{}}""")
            Unit
        },
        "nonstrings in parts" to {
            add(it, """{"type":"MaterialPartsComponent","parts":{"shaft":1}}""")
            Unit
        },
        "unknown parts field" to {
            add(it, """{"type":"MaterialPartsComponent","parts":{"shaft":"wood"},"ac":99}""")
            Unit
        },
        "negative capacity" to {
            add(it, """{"type":"ContainerComponent","capacityLb":-1}""")
            Unit
        },
        "duplicate contents" to {
            add(it, """{"type":"ContainerComponent","capacityLb":1,"containedEntityIds":["a","a"]}""")
            Unit
        },
        "unknown container field" to {
            add(it, """{"type":"ContainerComponent","capacityLb":1,"hp":99}""")
            Unit
        },
    )

    private fun secondCases(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "missing key target" to {
            add(it, """{"type":"KeyComponent"}""")
            Unit
        },
        "unknown key field" to {
            add(it, """{"type":"KeyComponent","unlocksEntityId":"a","override":true}""")
            Unit
        },
        "negative charges" to {
            add(it, """{"type":"ConsumableComponent","useId":"heal","charges":-1}""")
            Unit
        },
        "unknown consumable field" to {
            add(it, """{"type":"ConsumableComponent","useId":"heal","charges":1,"effect":"wish"}""")
            Unit
        },
    )

    private fun add(recipe: ObjectNode, json: String) {
        recipe.withArray("components").add(RecipeFixtures.component(json))
    }
}
