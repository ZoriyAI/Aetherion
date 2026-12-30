package ai.aetherion.domain

/** Durable verified command/result; raw model requests and hidden reasoning never belong here. */
data class CampaignEvent(
    val revision: Long,
    val operation: String,
    val seat: String,
    val verb: String,
    val input: String,
    val delta: String,
    val objects: List<ObjectVersion>,
) {
    init {
        require(revision >= 0 && operation.isNotBlank() && seat.isNotBlank() && verb.isNotBlank())
        require(objects.map { it.key }.distinct().size == objects.size)
    }
}

/** Null state records that this identity is no longer present, without removing its history. */
data class ObjectVersion(val key: String, val kind: String, val basis: String?, val parent: String?, val state: String?) {
    init {
        require(key.isNotBlank() && kind.isNotBlank())
        require(basis == null || basis.isNotBlank())
        require(parent == null || parent.isNotBlank() && parent != key)
    }
}
