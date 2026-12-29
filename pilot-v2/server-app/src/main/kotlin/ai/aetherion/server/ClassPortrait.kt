package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** A local vocation for a rules class. Its story need not be a sourced historical fact. */
@JvmRecord
internal data class ClassPortrait(val path: String, val hook: String) {
    init {
        path.loreLine(39)
        hook.loreLine(180)
    }
}

internal fun readClassPortraits(node: JsonNode): Map<ClassBasis, ClassPortrait> {
    require(node.isObject)
    return node.fields().asSequence().associate { (key, value) ->
        value.fieldsExactly("path", "hook")
        ClassBasis.valueOf(key) to ClassPortrait(value.text("path"), value.text("hook"))
    }
}
