package ai.aetherion.server

/** Operator-supplied switches, never accepted in a command or a model reply. */
internal data class RoleKnowledgeConfig(
    val gm: Boolean = false,
    val architect: Boolean = false,
    val operatorMcp: Boolean = false,
    val dnd5eApi: Boolean = false,
    val open5e: Boolean = false,
    val gmTools: Boolean = false,
    val architectTools: Boolean = false,
    val rulesMcp: Boolean = false,
    val catalogMcp: Boolean = false,
    val architectIdeas: Boolean = false,
) {
    companion object {
        private val flags = setOf("gm", "architect", "operatorMcp", "dnd5eApi", "open5e")

        private val toolFlags = setOf("gmTools", "architectTools", "rulesMcp", "catalogMcp")

        private fun expectedFlags(version: Int, ideas: Boolean) = when {
            version == 1 -> flags
            ideas -> flags + toolFlags + "architectIdeas"
            else -> flags + toolFlags
        }

        fun load(path: String? = System.getenv("AETHERION_KNOWLEDGE_CONFIG")): RoleKnowledgeConfig {
            if (path.isNullOrBlank()) return RoleKnowledgeConfig()
            return try {
                val data = trialJson.readTree(ReferenceConfigLoader.localFile(path))
                val version = data.path("schemaVersion")
                require(version.isInt && version.intValue() in 1..2)
                val expected = expectedFlags(version.intValue(), data.has("architectIdeas"))
                require(data.fieldNames().asSequence().toSet() == expected + "schemaVersion")
                require(expected.all { data.path(it).isBoolean })
                RoleKnowledgeConfig(
                    data["gm"].booleanValue(),
                    data["architect"].booleanValue(),
                    data["operatorMcp"].booleanValue(),
                    data["dnd5eApi"].booleanValue(),
                    data["open5e"].booleanValue(),
                    data.path("gmTools").asBoolean(),
                    data.path("architectTools").asBoolean(),
                    data.path("rulesMcp").asBoolean(),
                    data.path("catalogMcp").asBoolean(),
                    data.path("architectIdeas").asBoolean(),
                )
            } catch (_: Exception) {
                System.err.println("KNOWLEDGE status=DISABLED reason=INVALID_CONFIG")
                RoleKnowledgeConfig()
            }
        }
    }
}
