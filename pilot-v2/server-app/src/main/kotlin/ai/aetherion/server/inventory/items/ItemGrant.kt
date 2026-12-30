package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.observer.IdentityKnowledge
import ai.aetherion.observer.MagicDetection
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.json.JsonMapper

class Seat(val id: ActorId, val baseHp: HitPoints, val level: CharacterLevel, traits: Set<ModifierId>, val knowledge: EntityKnowledge) {
    val traits = buildSet { addAll(traits) }
}

/** Server-owned grant. The AI controls only recipe, never audience, health or knowledge. */
class ItemGrant(val owner: ActorId, val publicRef: EntityRef, seats: List<Seat>, val recipe: String, val equip: Boolean) {
    val seats = buildList { addAll(seats) }
    init {
        require(this.seats.size in 1..4 && this.seats.map { it.id }.distinct().size == this.seats.size)
        require(this.seats.any { it.id == owner })
    }
}

interface GrantCodecPort {
    fun encode(grant: ItemGrant): String
    fun decode(encoded: String): ItemGrant
}

class JacksonGrantAdapter : GrantCodecPort {
    private val mapper: ObjectMapper = JsonMapper.builder()
        .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
        .build()

    override fun encode(grant: ItemGrant): String {
        val data = mapper.createObjectNode()
            .put("owner", grant.owner.raw).put("publicRef", grant.publicRef.raw)
            .put("recipe", grant.recipe).put("equip", grant.equip)
        val seats = data.putArray("seats")
        grant.seats.forEach { seat ->
            val row = seats.addObject().put("id", seat.id.raw).put("hp", seat.baseHp.value).put("level", seat.level.value)
                .put("identity", seat.knowledge.identity.name).put("magic", seat.knowledge.magicDetection.name)
                .put("alias", seat.knowledge.personalAlias)
            val traits = row.putArray("traits")
            seat.traits.forEach { traits.add(it.raw) }
        }
        return mapper.writeValueAsString(data)
    }

    override fun decode(encoded: String): ItemGrant {
        val data = mapper.readTree(encoded)
        require(data.required("equip").isBoolean && data.required("seats").isArray)
        return ItemGrant(
            ActorId(data.required("owner").textValue()),
            EntityRef(data.required("publicRef").textValue()),
            data.required("seats").map(::seat),
            data.required("recipe").textValue(),
            data.required("equip").booleanValue(),
        )
    }

    private fun seat(row: JsonNode): Seat {
        require(row.required("traits").isArray)
        val knowledge = EntityKnowledge(
            IdentityKnowledge.valueOf(row.required("identity").textValue()),
            MagicDetection.valueOf(row.required("magic").textValue()),
            row.required("alias").textValue(),
        )
        return Seat(
            ActorId(row.required("id").textValue()),
            HitPoints(row.integer("hp")),
            CharacterLevel(row.integer("level")),
            row.required("traits").map { ModifierId(it.textValue()) }.toSet(),
            knowledge,
        )
    }

    private fun JsonNode.integer(field: String): Int = required(field).also { require(it.isInt) }.intValue()
}
