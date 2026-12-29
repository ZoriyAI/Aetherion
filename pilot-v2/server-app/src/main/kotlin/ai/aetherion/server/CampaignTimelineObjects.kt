package ai.aetherion.server

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.ObjectVersion
import com.fasterxml.jackson.databind.JsonNode

/** Only named image fields are printable. Unreviewed kinds expose identity and change type alone. */
internal class CampaignTimelineObjects {
    private val images = mutableMapOf<String, ObjectVersion>()
    private val revisions = mutableMapOf<String, Long>()
    private val origins = mutableMapOf<String, Long>()

    fun observe(event: CampaignEvent): List<Map<String, Any?>> = event.objects.map { image ->
        val old = images[image.key]
        val change = when {
            image.state == null -> "departed"
            old?.state == null -> "created"
            else -> "modified"
        }
        val fields = timelineFields(old, image)
        val record = mapOf(
            "key" to image.key,
            "kind" to image.kind,
            "basis" to image.basis,
            "parent" to image.parent,
            "change" to change,
            "previousRevision" to revisions[image.key],
            "originRevision" to origins.getOrPut(image.key) { event.revision },
            "fields" to fields,
            "projection" to if (image.kind in timelineSafeFields) "SELECTED_FIELDS" else "IDENTITY_ONLY",
        )
        images[image.key] = image
        revisions[image.key] = event.revision
        record
    }
}

private val timelineSafeFields = mapOf(
    "WORLD" to setOf("stage"),
    "DRAFT" to emptySet(),
    "PLACE" to setOf("name", "opening"),
    "CLOCK" to setOf("minute"),
    "THREAD" to setOf("idea", "decisions"),
    "RESIDENT" to setOf("person", "need", "role", "memory"),
    "HERO" to setOf(
        "species",
        "elvenLineage",
        "originId",
        "name",
        "skin",
        "sheet",
        "actor",
        "masteries",
        "funds",
        "balanceCp",
        "place",
        "levelGain",
    ),
    "WEAPON" to setOf("owner", "ability", "held", "purchase"),
    "ARMOR" to setOf("owner"),
    "SHIELD" to setOf("owner"),
    "SPELL" to setOf("owner"),
    "ROUTE" to setOf("to", "feet"),
    "AID" to setOf("helper", "place"),
    "SERVICE_CONTACT" to setOf("client", "person", "work", "asset", "rate"),
    "HIRE" to setOf("minute", "priceCp"),
    "WORK_ORDER" to setOf("recipient", "minute", "minutes"),
    "WORK_RESULT" to setOf("minute", "status"),
    "PLACE_REPORT" to setOf("place", "minute", "source"),
)

private fun timelineImage(image: ObjectVersion?): JsonNode? {
    val text = image?.state ?: return null
    val tree = trialJson.readTree(text)
    if (image.kind == "CLOCK" && tree.isIntegralNumber) return trialJson.createObjectNode().set<JsonNode>("minute", tree)
    val safe = trialJson.createObjectNode()
    timelineSafeFields[image.kind].orEmpty().forEach { field -> tree.get(field)?.let { safe.set<JsonNode>(field, it) } }
    return safe
}

private fun timelineFields(old: ObjectVersion?, fresh: ObjectVersion): List<Map<String, Any?>> {
    val result = mutableListOf<Map<String, Any?>>()
    timelineDiff(timelineImage(old), timelineImage(fresh), emptyList(), result)
    if (old == null) return result
    for ((path, a, b) in listOf(
        Triple("kind", old.kind, fresh.kind),
        Triple("basis", old.basis, fresh.basis),
        Triple("parent", old.parent, fresh.parent),
    )) {
        if (a != b) {
            result.add(
                mapOf(
                    "path" to listOf(path),
                    "before" to a,
                    "after" to b,
                    "beforePresent" to true,
                    "afterPresent" to true,
                ),
            )
        }
    }
    return result
}

private fun timelineDiff(before: JsonNode?, after: JsonNode?, path: List<String>, result: MutableList<Map<String, Any?>>) {
    if (before == after) return
    if ((before == null || before.isObject) && (after == null || after.isObject)) {
        val names = (before?.fieldNames()?.asSequence().orEmpty() + after?.fieldNames()?.asSequence().orEmpty()).distinct().sorted()
        names.forEach { timelineDiff(before?.get(it), after?.get(it), path + it, result) }
        return
    }
    result.add(
        mapOf(
            "path" to path,
            "before" to before,
            "after" to after,
            "beforePresent" to (before != null),
            "afterPresent" to (after != null),
        ),
    )
}
