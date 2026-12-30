package ai.aetherion.ai

import com.fasterxml.jackson.databind.node.ObjectNode

internal object RecipeWeaponCases {
    fun all(): List<Pair<String, (ObjectNode) -> Unit>> = firstCases() + secondCases()

    private fun firstCases(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "unknown weapon field" to {
            RecipeFixtures.weapon(it).put("attackBonus", 99)
            Unit
        },
        "missing damage type" to {
            RecipeFixtures.weapon(it).remove("damageType")
            Unit
        },
        "numeric string" to {
            RecipeFixtures.weapon(it).put("diceCount", "1")
            Unit
        },
        "fractional hands" to {
            RecipeFixtures.weapon(it).put("handsRequired", 1.5)
            Unit
        },
        "three hands" to {
            RecipeFixtures.weapon(it).put("handsRequired", 3)
            Unit
        },
        "zero range" to {
            RecipeFixtures.weapon(it).put("normalRangeFt", 0)
            Unit
        },
    )

    private fun secondCases(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "zero dice" to {
            RecipeFixtures.weapon(it).put("diceCount", 0)
            Unit
        },
        "d20 weapon" to {
            RecipeFixtures.weapon(it).put("diceSides", 20)
            Unit
        },
        "unknown damage type" to {
            RecipeFixtures.weapon(it).put("damageType", "PLASMA")
            Unit
        },
        "unknown mastery" to {
            RecipeFixtures.weapon(it).put("mastery", "INSTANT_KILL")
            Unit
        },
        "integer overflow" to {
            RecipeFixtures.weapon(it).put("diceCount", 2_147_483_648L)
            Unit
        },
        "blank identifier" to {
            RecipeFixtures.weapon(it).put("weaponId", " ")
            Unit
        },
    )
}
