package ai.aetherion.server

import ai.aetherion.ai.DiegeticSkin
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import com.fasterxml.jackson.databind.JsonNode

internal data class SnapshotMetadata(val itemId: EntityId, val grant: ItemGrant, val skin: DiegeticSkin)

internal fun encodeMetadata(snapshot: CampaignSnapshot): Map<String, Any?> = mapOf(
    "owner" to snapshot.grant.owner.raw,
    "publicRef" to snapshot.grant.publicRef.raw,
    "itemEntityId" to snapshot.itemEntityId.raw,
    "seats" to snapshot.grant.seats.map {
        mapOf(
            "id" to it.id.raw,
            "baseHp" to it.baseHp.value,
            "level" to it.level.value,
            "traits" to it.traits.map { trait -> trait.raw },
            "identity" to it.knowledge.identity.name,
            "magicDetection" to it.knowledge.magicDetection.name,
            "personalAlias" to it.knowledge.personalAlias,
        )
    },
    "skin" to mapOf(
        "nameRu" to snapshot.skin.nameRu,
        "nameEn" to snapshot.skin.nameEn,
        "descriptionRu" to snapshot.skin.descriptionRu,
        "descriptionEn" to snapshot.skin.descriptionEn,
        "modelGlb" to snapshot.skin.modelGlb,
        "worldStyle" to snapshot.skin.worldStyle,
    ),
)

internal fun decodeMetadata(data: JsonNode): SnapshotMetadata {
    data.fieldsExactly("owner", "publicRef", "itemEntityId", "seats", "skin")
    val grant = ItemGrant(ActorId(data.text("owner")), EntityRef(data.text("publicRef")), data.rows("seats").map(::decodeSeat), "", false)
    return SnapshotMetadata(EntityId(data.text("itemEntityId")), grant, decodeSkin(data.required("skin")))
}

private fun decodeSeat(row: JsonNode): Seat {
    row.fieldsExactly("id", "baseHp", "level", "traits", "identity", "magicDetection", "personalAlias")
    val traits = row.rows("traits").map { ModifierId(it.text()) }
    require(traits.distinct().size == traits.size)
    return Seat(
        ActorId(row.text("id")),
        HitPoints(row.integer("baseHp")),
        CharacterLevel(row.integer("level")),
        traits.toSet(),
        EntityKnowledge(row.enum("identity"), row.enum("magicDetection"), row.optionalText("personalAlias")),
    )
}

private fun decodeSkin(row: JsonNode): DiegeticSkin {
    row.fieldsExactly("nameRu", "nameEn", "descriptionRu", "descriptionEn", "modelGlb", "worldStyle")
    return DiegeticSkin(
        row.text("nameRu"),
        row.text("nameEn"),
        row.text("descriptionRu"),
        row.text("descriptionEn"),
        row.optionalText("modelGlb"),
        row.optionalText("worldStyle"),
    )
}
