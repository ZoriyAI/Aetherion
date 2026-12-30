package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignTransaction
import java.sql.Connection

internal class JdbcCampaignTransaction(private var connection: Connection, private val prepareWrite: () -> Connection) :
    CampaignTransaction {
    private var active = true

    override fun load(id: CampaignId): CampaignSave? {
        check(active) { "Transaction has finished" }
        return loadSave(connection, id)
    }

    override fun save(save: CampaignSave, expectedVersion: Long?) {
        check(active) { "Transaction has finished" }
        connection = prepareWrite()
        writeSave(connection, save, expectedVersion)
    }

    override fun appendEvent(id: CampaignId, event: CampaignEvent) {
        check(active) { "Transaction has finished" }
        connection = prepareWrite()
        appendCampaignEvent(connection, id, event)
    }

    override fun history(id: CampaignId, after: Long, through: Long): List<CampaignEvent> {
        check(active) { "Transaction has finished" }
        return readCampaignHistory(connection, id, after, through)
    }

    fun finish() {
        active = false
    }
}
