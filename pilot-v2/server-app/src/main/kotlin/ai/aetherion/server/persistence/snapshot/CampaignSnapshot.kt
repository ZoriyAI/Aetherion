package ai.aetherion.server

import ai.aetherion.ai.DiegeticSkin
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.StateInvariantChecker
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.JsonNode

/** Internal storage model. Never passed to an observer output port. */
data class CampaignSnapshot(
    val campaignId: CampaignId,
    val pin: CampaignCatalogPin,
    val catalogFileSha256: Sha256,
    val stateVersion: Long,
    val state: CampaignState,
    val itemEntityId: EntityId,
    val grant: ItemGrant,
    val skin: DiegeticSkin,
) {
    fun validate() {
        require(stateVersion >= 0)
        require(itemEntityId == EntityId("item:" + grant.publicRef.raw))
        require(listOf(skin.nameRu, skin.nameEn, skin.descriptionRu, skin.descriptionEn).all { it.isNotBlank() })
        StateInvariantChecker().check(state)
        require(state.entities.count { it.id == itemEntityId } == 1)
        require(state.actors.map { it.id }.toSet() == grant.seats.map { it.id }.toSet())
    }
}

interface CampaignSnapshotCodecPort {
    fun encode(snapshot: CampaignSnapshot): String
    fun decode(save: CampaignSave): CampaignSnapshot
}

class JacksonCampaignSnapshotAdapter : CampaignSnapshotCodecPort {
    override fun encode(snapshot: CampaignSnapshot): String = snapshotOperation {
        snapshot.validate()
        snapshotJson.writeValueAsString(
            mapOf(
                "snapshotVersion" to 2,
                "campaignId" to snapshot.campaignId.raw,
                "catalogFileSha256" to snapshot.catalogFileSha256.raw,
                "catalogSnapshotSha256" to snapshot.pin.snapshotSha256.raw,
                "registrySha256" to snapshot.pin.registrySha256.raw,
                "stateVersion" to snapshot.stateVersion,
                "state" to encodeState(snapshot.state),
                "metadata" to encodeMetadata(snapshot),
            ),
        )
    }

    override fun decode(save: CampaignSave): CampaignSnapshot = snapshotOperation {
        require(save.saveSchemaVersion == 2)
        val data = requireNotNull(snapshotJson.readTree(save.payload))
        validateEnvelope(data, save)
        val metadata = decodeMetadata(data.required("metadata"))
        CampaignSnapshot(
            save.campaignId,
            save.pin,
            Sha256(data.text("catalogFileSha256")),
            save.stateVersion,
            decodeState(data.required("state")),
            metadata.itemId,
            metadata.grant,
            metadata.skin,
        )
            .also { it.validate() }
    }
    private fun validateEnvelope(data: JsonNode, save: CampaignSave) {
        data.fieldsExactly(
            "snapshotVersion",
            "campaignId",
            "catalogFileSha256",
            "catalogSnapshotSha256",
            "registrySha256",
            "stateVersion",
            "state",
            "metadata",
        )
        require(data.integer("snapshotVersion") == save.saveSchemaVersion)
        val id = CampaignId(data.text("campaignId"))
        val pin = CampaignCatalogPin(Sha256(data.text("catalogSnapshotSha256")), Sha256(data.text("registrySha256")))
        val version = data.long("stateVersion")
        require(id == save.campaignId && pin == save.pin && version == save.stateVersion)
    }
}

internal fun <T> snapshotOperation(action: () -> T): T = try {
    action()
} catch (failure: JsonProcessingException) {
    throw StorageFailure.Integrity("Malformed campaign snapshot", failure)
} catch (failure: IllegalArgumentException) {
    throw StorageFailure.Integrity("Invalid campaign snapshot", failure)
}
