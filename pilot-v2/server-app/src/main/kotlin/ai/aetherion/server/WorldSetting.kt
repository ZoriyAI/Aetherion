package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** Agreed fictional boundaries remain available even when no class has a sourced motif. */
@JvmRecord
internal data class WorldSetting(
    val world: String,
    val era: String,
    val principles: List<String>,
    val peoples: List<String>,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val origins: List<WorldOrigin>? = null,
) {
    init {
        world.loreLine(90)
        era.loreLine(90)
        require(principles.size in 1..4 && peoples.size in 0..6)
        require(principles.distinct().size == principles.size && peoples.distinct().size == peoples.size)
        principles.forEach { it.loreLine(160) }
        peoples.forEach { it.loreLine(60) }
        origins?.let { entries ->
            require(entries.size in 1..6 && entries.size == peoples.size)
            entries.forEachIndexed { index, origin -> require(origin.id == "origin-${index + 1}") }
        }
    }
}

/** One possible personal training history, never an innate property of a people or a rules grant. */
@JvmRecord
internal data class WorldOrigin(val id: String, val life: String, val example: String, val background: CharacterSheetBackground) {
    init {
        require(id.matches(Regex("origin-[1-6]")))
        life.loreLine(140)
        example.loreLine(140)
    }
}

internal fun readWorldSetting(node: JsonNode): WorldSetting {
    require(node.isObject && node.fieldNames().asSequence().toSet() - "origins" == setOf("world", "era", "principles", "peoples"))
    return WorldSetting(
        node.text("world"),
        node.text("era"),
        node.rows("principles").map { it.text() },
        node.rows("peoples").map { it.text() },
        node.get("origins")?.let { entries ->
            require(entries.isArray)
            entries.map { origin ->
                origin.fieldsExactly("id", "life", "example", "background")
                WorldOrigin(
                    origin.text("id"),
                    origin.text("life"),
                    origin.text("example"),
                    CharacterSheetBackground.valueOf(origin.text("background")),
                )
            }
        },
    )
}
