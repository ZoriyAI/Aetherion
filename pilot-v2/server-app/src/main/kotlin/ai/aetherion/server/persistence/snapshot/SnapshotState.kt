package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import ai.aetherion.domain.WorldEntity
import com.fasterxml.jackson.databind.JsonNode

internal fun encodeState(state: CampaignState): Map<String, Any> = mapOf(
    "actors" to state.actors.map { actor ->
        mapOf(
            "id" to actor.id.raw,
            "hp" to actor.hp.value,
            "maxHp" to actor.maxHp.value,
            "tempHp" to actor.tempHp.value,
            "activeConcentrations" to actor.activeConcentrations.map { it.raw },
            "slots" to actor.slots.map { mapOf("circle" to it.circle.value, "used" to it.used.value, "max" to it.max.value) },
        )
    },
    "entities" to state.entities.map { entity ->
        mapOf("id" to entity.id.raw, "blueprintId" to entity.blueprintId?.raw, "components" to entity.components.map(::encodeComponent))
    },
)

internal fun decodeState(data: JsonNode): CampaignState {
    data.fieldsExactly("actors", "entities")
    return CampaignState(data.rows("actors").map(::decodeActor), data.rows("entities").map(::decodeEntity))
}

private fun decodeActor(row: JsonNode): ActorState {
    row.fieldsExactly("id", "hp", "maxHp", "tempHp", "activeConcentrations", "slots")
    return ActorStateCodec.restore(
        ActorId(row.text("id")),
        HitPoints(row.integer("hp")),
        HitPoints(row.integer("maxHp")),
        HitPoints(row.integer("tempHp")),
        row.rows("activeConcentrations").map { SpellId(it.text()) },
        row.rows("slots").map {
            it.fieldsExactly("circle", "used", "max")
            SpellSlots(SpellCircle(it.integer("circle")), SlotCount(it.integer("used")), SlotCount(it.integer("max")))
        },
    )
}

private fun decodeEntity(row: JsonNode): WorldEntity {
    row.fieldsExactly("id", "blueprintId", "components")
    return WorldEntity(
        EntityId(row.text("id")),
        row.optionalText("blueprintId")?.let(::BlueprintId),
        row.rows("components").map(::decodeComponent),
    )
}
