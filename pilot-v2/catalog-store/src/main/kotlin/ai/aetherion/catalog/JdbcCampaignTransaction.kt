package ai.aetherion.catalog

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignTransaction
import java.sql.Connection

internal class JdbcCampaignTransaction(private val connection: Connection) : CampaignTransaction {
    private var active = true

    override fun load(id: CampaignId): CampaignSave? {
        check(active) { "Transaction has finished" }
        return loadSave(connection, id)
    }

    override fun save(save: CampaignSave, expectedVersion: Long?) {
        check(active) { "Transaction has finished" }
        writeSave(connection, save, expectedVersion)
    }

    fun finish() {
        active = false
    }
}
