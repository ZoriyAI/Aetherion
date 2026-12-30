package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure

internal fun validateEventOrder(savedRevision: Long, previous: Long?, event: CampaignEvent) {
    if (event.revision != savedRevision) throw StorageFailure.Conflict("History must match saved revision")
    if (previous == null) {
        if (event.verb != "IMPORT" && !(event.verb == "CREATE" && event.revision == 1L)) {
            throw StorageFailure.Conflict("History must start with CREATE at revision one or IMPORT")
        }
    } else if (previous == Long.MAX_VALUE || event.revision != previous + 1 || event.verb in setOf("CREATE", "IMPORT")) {
        throw StorageFailure.Conflict("History must advance by exactly one")
    }
}

internal fun validateObjectChanges(known: Map<String, ObjectVersion>, changes: List<ObjectVersion>) {
    if (changes.map { it.key }.distinct().size != changes.size) throw StorageFailure.Integrity("Repeated object key in event")
    val added = changes.filter { it.key !in known }.associateBy { it.key }
    changes.forEach { obj ->
        val original = known[obj.key]
        if (original == null) validateObjectOrigin(known, added, obj) else validateObjectIdentity(original, obj)
    }
    added.values.forEach { checkParentChain(known, added, it) }
}

private fun validateObjectIdentity(original: ObjectVersion, obj: ObjectVersion) {
    if (obj.kind != original.kind || obj.basis != original.basis || obj.parent != original.parent) {
        throw StorageFailure.Integrity("Object identity, basis and parent are immutable")
    }
}

private fun validateObjectOrigin(known: Map<String, ObjectVersion>, added: Map<String, ObjectVersion>, obj: ObjectVersion) {
    if (obj.state == null) throw StorageFailure.Integrity("New object requires an initial image")
    if (obj.parent != null && obj.parent !in known && obj.parent !in added) {
        throw StorageFailure.Integrity("Object parent is not recorded in this campaign")
    }
}

private fun checkParentChain(known: Map<String, ObjectVersion>, added: Map<String, ObjectVersion>, obj: ObjectVersion) {
    val visited = mutableSetOf(obj.key)
    var parent = obj.parent
    while (parent != null && parent !in known) {
        if (!visited.add(parent)) throw StorageFailure.Integrity("Object parent cycle")
        parent = added[parent]?.parent
    }
}
