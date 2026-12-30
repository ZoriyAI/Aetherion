package ai.aetherion.ai

/** One draft identity's name, public occupation and goal; these fields grant no mechanics. */
data class ResidentRoleSlot(val person: String, val role: String, val need: String)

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
        ResidentRoleSlot("person", "personRole", "need"),
        ResidentRoleSlot("secondPerson", "secondRole", "secondNeed"),
        ResidentRoleSlot("thirdPerson", "thirdRole", "thirdNeed"),
    )

    /** The role extension's exact field names, in resident-slot order. */
    val names = slots.map { it.role }
}
