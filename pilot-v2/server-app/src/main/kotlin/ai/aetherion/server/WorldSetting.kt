package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** Agreed fictional boundaries remain available even when no class has a sourced motif. */
@JvmRecord
internal data class WorldSetting(val world: String, val era: String, val principles: List<String>, val peoples: List<String>) {
    init {
        world.loreLine(90)
        era.loreLine(90)
        require(principles.size in 1..4 && peoples.size in 0..6)
        require(principles.distinct().size == principles.size && peoples.distinct().size == peoples.size)
        principles.forEach { it.loreLine(160) }
        peoples.forEach { it.loreLine(60) }
    }
}

internal fun readWorldSetting(node: JsonNode): WorldSetting {
    node.fieldsExactly("world", "era", "principles", "peoples")
    return WorldSetting(
        node.text("world"),
        node.text("era"),
        node.rows("principles").map { it.text() },
        node.rows("peoples").map { it.text() },
    )
}
