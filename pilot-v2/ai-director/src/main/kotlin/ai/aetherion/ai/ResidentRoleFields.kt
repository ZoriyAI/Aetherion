package ai.aetherion.ai

/** A name-field/occupation-field pair in an architect draft; neither field is a mechanical class. */
data class ResidentRoleSlot(val person: String, val role: String)

/**
 * Shared live-draft contract for [LocalStoryAdapter] and the campaign server's authoritative parser.
 *
 * These keys extend existing resident slots only when `residentRoles=true`; they do not change
 * [StoryRole.fields] or scripted [StoryPort] providers. The server owns occupancy, identity and
 * regeneration. A public occupation may repeat across people and grants no abilities.
 */
object ResidentRoleFields {
    /** Maximum Unicode character count in one public occupation, matching the generated JSON Schema. */
    const val LIMIT = 80

    /** Stable slot correspondence shared by request schema construction and campaign draft parsing. */
    val slots = listOf(
        ResidentRoleSlot("person", "personRole"),
        ResidentRoleSlot("secondPerson", "secondRole"),
        ResidentRoleSlot("thirdPerson", "thirdRole"),
    )

    /** The role extension's exact field names, in resident-slot order. */
    val names = slots.map { it.role }
}
