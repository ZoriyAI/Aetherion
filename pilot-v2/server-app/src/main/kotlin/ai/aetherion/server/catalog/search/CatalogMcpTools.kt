package ai.aetherion.server

/** Descriptions constrain discovery to the same typed DSL as the operator console. */
internal object CatalogMcpTools {
    private fun objectSchema(properties: Map<String, Any>, required: List<String> = emptyList()) =
        mapOf("type" to "object", "properties" to properties, "required" to required, "additionalProperties" to false)

    private val filterRef = mapOf("\$ref" to "#/\$defs/filter")
    private val filterSchema = mapOf(
        "oneOf" to listOf(
            objectSchema(
                mapOf("field" to mapOf("type" to "string", "minLength" to 1), "code" to mapOf("type" to "string", "minLength" to 1)),
                listOf("field", "code"),
            ),
            objectSchema(
                mapOf(
                    "field" to mapOf("type" to "string", "minLength" to 1),
                    "min" to mapOf("type" to "number"),
                    "max" to mapOf("type" to "number"),
                ),
                listOf("field"),
            ) +
                mapOf("anyOf" to listOf(mapOf("required" to listOf("min")), mapOf("required" to listOf("max")))),
            objectSchema(mapOf("all" to mapOf("type" to "array", "minItems" to 1, "maxItems" to 63, "items" to filterRef)), listOf("all")),
            objectSchema(mapOf("any" to mapOf("type" to "array", "minItems" to 1, "maxItems" to 63, "items" to filterRef)), listOf("any")),
            objectSchema(mapOf("not" to filterRef), listOf("not")),
        ),
    )

    fun ruleCards(arguments: com.fasterxml.jackson.databind.JsonNode): Map<String, Any> {
        require(arguments.size() == 1 && arguments.path("topics").isArray)
        val topics = arguments.required("topics")
        require(topics.size() in 1..5 && topics.all { it.isTextual })
        val ids = topics.map { it.textValue() }
        require(ids.distinct() == ids && ids.all { it in DirectorRules.index() })
        return mapOf("edition" to "SRD-5.2.1", "usage" to "ADVISORY", "cards" to ids.map { DirectorRules.article(it) })
    }

    val definitions = listOf(
        mapOf(
            "name" to "rules_lookup",
            "description" to "Get one to five reviewed Russian D&D 2024 summaries with SRD 5.2.1 page references. Not game state.",
            "inputSchema" to objectSchema(
                mapOf(
                    "topics" to mapOf(
                        "type" to "array",
                        "minItems" to 1,
                        "maxItems" to 5,
                        "uniqueItems" to true,
                        "items" to mapOf("type" to "string", "enum" to DirectorRules.index()),
                    ),
                ),
                listOf("topics"),
            ),
            "annotations" to mapOf("readOnlyHint" to true, "openWorldHint" to false),
        ),
        mapOf(
            "name" to "catalog_dictionary",
            "description" to "Read the pinned catalog's typed field/code dictionary and languages. No campaign data.",
            "inputSchema" to objectSchema(emptyMap()),
            "annotations" to mapOf("readOnlyHint" to true, "openWorldHint" to false),
        ),
        mapOf(
            "name" to "catalog_search",
            "description" to
                "Search accepted pinned catalog rows by typed filter. Use dictionary fields/codes; term {field,code}, range {field,min/max}, {all:[filters]}, {any:[filters]}, {not:filter}. Maximum depth 8, nodes 64. Unknown facts remain unknown. No names, free text, references or gameplay grants.",
            "inputSchema" to objectSchema(
                mapOf(
                    "filter" to filterRef,
                    "locale" to mapOf("type" to "string", "enum" to listOf("RU", "EN"), "default" to "RU"),
                    "limit" to mapOf("type" to "integer", "minimum" to 1, "maximum" to 8, "default" to 8),
                ),
                listOf("filter"),
            ) + mapOf("\$defs" to mapOf("filter" to filterSchema)),
            "annotations" to mapOf("readOnlyHint" to true, "openWorldHint" to false),
        ),
    )
}
