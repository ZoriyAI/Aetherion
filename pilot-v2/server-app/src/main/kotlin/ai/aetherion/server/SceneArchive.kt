package ai.aetherion.server

import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave

/** A network is opt-in at creation. Existing situation-trial-1 files keep their original format. */
internal data class SceneArchive(val record: TrialRecord, val book: ContactBook? = null, val deliveries: List<Delivery> = emptyList()) {
    val revision get() = record.events.size.toLong() + deliveries.size
    val linked get() = book?.let { LinkedScene(record, it, deliveries) }

    init {
        require(book != null || deliveries.isEmpty())
        record.draft.checkExclusions()
        linked?.validate()
    }

    fun encode(id: CampaignId, pin: CampaignCatalogPin): CampaignSave {
        val format = if (book == null) BASIC else NETWORK
        return CampaignSave(id, 1, format, pin, revision, trialJson.writeValueAsString(linked ?: record))
    }

    companion object {
        private const val BASIC = "situation-trial-1"
        private const val NETWORK = "situation-network-1"

        fun decode(save: CampaignSave, pin: CampaignCatalogPin): SceneArchive {
            require(save.saveSchemaVersion == 1 && save.pin == pin)
            val decoded = when (save.engineVersion) {
                BASIC -> SceneArchive(trialJson.readValue(save.payload, TrialRecord::class.java))
                NETWORK -> trialJson.readValue(save.payload, LinkedScene::class.java).let {
                    SceneArchive(it.scene, it.network, it.deliveries)
                }
                else -> error("Unknown situation format")
            }
            require(decoded.revision == save.stateVersion)
            SituationReadback(decoded.record, decoded.linked)
            return decoded
        }
    }
}
