package ai.aetherion.server

import ai.aetherion.ai.ResidentRoleFields
import com.fasterxml.jackson.databind.node.ObjectNode

/** Public life in a place, never a source of powers, prices, services or consent. Empty maps represent pre-role drafts. */
@JvmRecord
internal data class ResidentRoles(val current: Map<ResidentKey, String>, val previous: List<Map<ResidentKey, String>> = emptyList()) {
    init {
        require(current.isNotEmpty() || previous.any { it.isNotEmpty() })
    }

    fun validate(cast: SceneResidents) {
        require(previous.size == cast.previous.size)
        checkRoster(current, cast.keys())
        previous.zip(cast.previous).forEach { (roles, people) ->
            checkRoster(roles, ResidentKey.entries.take(people.size + 1))
        }
    }

    private fun checkRoster(roles: Map<ResidentKey, String>, keys: List<ResidentKey>) {
        if (roles.isEmpty()) return
        require(roles.keys == keys.toSet())
        roles.values.forEach { it.publicLine(ResidentRoleFields.LIMIT) }
    }

    fun undo() = of(previous.last(), previous.dropLast(1))

    companion object {
        private val slots = ResidentKey.entries.zip(ResidentRoleFields.names).toMap()
        val fields = ResidentRoleFields.names.toSet()

        /** Historic simulations contain no role fields. Partial proposals cannot silently downgrade. */
        fun parse(node: ObjectNode, keys: List<ResidentKey>): ResidentRoles? {
            if (fields.none(node::has)) return null
            draftRequirement(fields.all(node::has), "INCOMPLETE_RESIDENT_ROLES")
            for ((key, field) in slots) {
                if (key in keys) {
                    draftText(node, field, ResidentRoleFields.LIMIT)
                } else {
                    draftRequirement(node.path(field).textValue().isEmpty(), "ROLE_WITHOUT_RESIDENT:$field")
                }
            }
            return ResidentRoles(keys.associateWith { node.path(slots.getValue(it)).textValue() })
        }

        fun revise(old: SceneResidents, next: SceneResidents): ResidentRoles? {
            val history = old.roles?.previous ?: List(old.previous.size) { emptyMap() }
            return of(next.roles?.current.orEmpty(), history + old.roles?.current.orEmpty())
        }

        fun of(current: Map<ResidentKey, String>, history: List<Map<ResidentKey, String>> = emptyList()) =
            if (current.isEmpty() && history.all { it.isEmpty() }) null else ResidentRoles(current, history)
    }
}

/** Keep strict records round-trippable. Only persisted snapshots omit null roles for historical hashes. */
internal fun ObjectNode.residentRoleFields(encode: Boolean) {
    fun complete(node: com.fasterxml.jackson.databind.JsonNode) {
        if (node !is ObjectNode) return
        if (encode && node.path("roles").isNull) node.remove("roles")
        if (!encode && !node.has("roles")) node.putNull("roles")
    }
    complete(path("residents"))
    path("journey").path("away").forEach { complete(it.path("people")) }
    complete(at("/journey/walk/draft/people"))
}
