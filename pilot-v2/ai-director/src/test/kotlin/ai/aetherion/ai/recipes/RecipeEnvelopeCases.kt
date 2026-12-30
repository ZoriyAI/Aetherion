package ai.aetherion.ai

import com.fasterxml.jackson.databind.node.ObjectNode

internal object RecipeEnvelopeCases {
    fun all(): List<Pair<String, (ObjectNode) -> Unit>> = firstCases() + secondCases()

    private fun firstCases(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "spoofed static mode" to {
            it.put("isStaticTemplate", false)
            Unit
        },
        "unknown root field" to {
            it.put("hp", 999)
            Unit
        },
        "wrong version" to {
            it.put("recipeVersion", "1.0")
            Unit
        },
        "unknown entity kind" to {
            it.put("entityKind", "cheat")
            Unit
        },
        "missing skin" to {
            it.remove("skin")
            Unit
        },
        "unknown skin field" to {
            RecipeFixtures.skin(it).put("mechanicalBonus", 10)
            Unit
        },
    )

    private fun secondCases(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "oversized skin name" to {
            RecipeFixtures.skin(it).put("nameEn", "a".repeat(121))
            Unit
        },
        "oversized description" to {
            RecipeFixtures.skin(it).put("descriptionEn", "a".repeat(601))
            Unit
        },
        "remote model URL" to {
            RecipeFixtures.skin(it).put("modelGlb", "https://example.com/a.glb")
            Unit
        },
        "absolute model path" to {
            RecipeFixtures.skin(it).put("modelGlb", "/props/a.glb")
            Unit
        },
        "unknown component type" to {
            RecipeFixtures.weapon(it).put("type", "DamageOverride")
            Unit
        },
        "empty components" to {
            it.withArray("components").removeAll()
            Unit
        },
        "too many components" to {
            repeat(13) { _ -> it.withArray("components").add(RecipeFixtures.weapon(it).deepCopy()) }
            Unit
        },
    )
}
