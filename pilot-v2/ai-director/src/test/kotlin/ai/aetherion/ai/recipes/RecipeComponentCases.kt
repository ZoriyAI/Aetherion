package ai.aetherion.ai

import com.fasterxml.jackson.databind.node.ObjectNode

internal object RecipeComponentCases {
    fun all(): List<Pair<String, (ObjectNode) -> Unit>> = firstCases() + secondCases()

    private fun firstCases(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "unknown slot" to {
            RecipeFixtures.equipment(it).put("slot", "THIRD_HAND")
            Unit
        },
        "three equipment hands" to {
            RecipeFixtures.equipment(it).put("handsRequired", 3)
            Unit
        },
        "negative light" to {
            RecipeFixtures.light(it).put("brightFt", -1)
            Unit
        },
        "oversized dim radius" to {
            RecipeFixtures.light(it).put("dimFt", 121)
            Unit
        },
        "unknown light field" to {
            RecipeFixtures.light(it).put("dc", 1)
            Unit
        },
    )

    private fun secondCases(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "unknown magic field" to {
            RecipeFixtures.magic(it).put("effect", "wish")
            Unit
        },
        "unknown magic nature" to {
            RecipeFixtures.magic(it).put("nature", "CERTAIN")
            Unit
        },
        "unknown active state" to {
            RecipeFixtures.magic(it).put("activeEffect", "ALWAYS")
            Unit
        },
        "negative expiry" to {
            RecipeFixtures.light(it).put("expiresAtRound", -1)
            Unit
        },
        "exact duplicate component" to {
            it.withArray("components").add(RecipeFixtures.weapon(it).deepCopy())
            Unit
        },
    )
}
