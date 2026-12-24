package ai.aetherion.observer

import java.util.UUID

/** Public instance identity, deliberately distinct from saved/canonical entity IDs. */
@JvmInline
value class EntityRef(val raw: String) {
    init {
        require(UUID.fromString(raw).toString() == raw) { "public_reference_must_be_canonical_uuid" }
    }
}

@JvmInline
value class AppearanceKey(val raw: String) {
    init {
        require(raw.isNotBlank()) { "appearance_key_required" }
    }
}

enum class IdentityKnowledge { UNIDENTIFIED, IDENTIFIED }
enum class MagicDetection { UNKNOWN, DETECTED, CONFIRMED_NONMAGICAL }
enum class DcVisibility { HIDDEN, PRIVATE, PUBLIC }

/** Evidence belongs to one actor. Identification never implicitly detects magic. */
data class EntityKnowledge(
    val identity: IdentityKnowledge = IdentityKnowledge.UNIDENTIFIED,
    val magicDetection: MagicDetection = MagicDetection.UNKNOWN,
    val personalAlias: String? = null,
) {
    init {
        require(personalAlias == null || personalAlias.isNotBlank()) { "personal_alias_must_not_be_blank" }
    }
}
