package ai.aetherion.catalog

import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.StorageFailure
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet

internal fun loadSave(connection: Connection, id: CampaignId): CampaignSave? =
    connection.prepareStatement("SELECT * FROM campaign_saves WHERE campaign_id = ?").use { query ->
        query.setString(1, id.raw)
        query.executeQuery().use { rows -> readSave(rows, id) }
    }

private fun readSave(rows: ResultSet, id: CampaignId): CampaignSave? = if (rows.next()) {
    CampaignSave(
        id,
        rows.getInt("save_schema_version"),
        rows.getString("engine_version"),
        CampaignCatalogPin(Sha256(rows.getString("catalog_snapshot_sha256")), Sha256(rows.getString("registry_sha256"))),
        rows.getLong("state_version"),
        rows.getString("payload"),
    )
} else {
    null
}

internal fun writeSave(connection: Connection, save: CampaignSave, expectedVersion: Long?) {
    val previous = loadSave(connection, save.campaignId)
    if (previous == null) {
        if (expectedVersion != null) throw StorageFailure.Conflict("Campaign does not exist")
        insertSave(connection, save)
        return
    }
    if (expectedVersion != previous.stateVersion || save.stateVersion != previous.stateVersion + 1) {
        throw StorageFailure.Conflict("Campaign state version conflict")
    }
    if (save.pin != previous.pin || save.saveSchemaVersion != previous.saveSchemaVersion) {
        throw StorageFailure.Integrity("Catalog pin and save schema require an explicit upgrade")
    }
    updateSave(connection, save, expectedVersion)
}

private fun insertSave(connection: Connection, save: CampaignSave) {
    connection.prepareStatement("INSERT INTO campaign_catalog_pins VALUES (?, ?, ?)").use { query ->
        query.setString(1, save.campaignId.raw)
        query.setString(2, save.pin.snapshotSha256.raw)
        query.setString(3, save.pin.registrySha256.raw)
        query.executeUpdate()
    }
    connection.prepareStatement("INSERT INTO campaign_saves VALUES (?, ?, ?, ?, ?, ?, ?)").use { query ->
        query.setString(1, save.campaignId.raw)
        query.setInt(2, save.saveSchemaVersion)
        query.setString(3, save.engineVersion)
        query.setString(4, save.pin.snapshotSha256.raw)
        query.setString(5, save.pin.registrySha256.raw)
        query.setLong(6, save.stateVersion)
        query.setString(7, save.payload)
        query.executeUpdate()
    }
}

internal fun updateSave(connection: Connection, save: CampaignSave, expectedVersion: Long) {
    connection.prepareStatement(
        "UPDATE campaign_saves SET save_schema_version = ?, engine_version = ?, state_version = ?, payload = ? " +
            "WHERE campaign_id = ? AND state_version = ?",
    ).use { query ->
        bindUpdate(query, save, expectedVersion)
        if (query.executeUpdate() != 1) throw StorageFailure.Conflict("Campaign state version conflict")
    }
}

private fun bindUpdate(query: PreparedStatement, save: CampaignSave, expectedVersion: Long) {
    query.setInt(1, save.saveSchemaVersion)
    query.setString(2, save.engineVersion)
    query.setLong(3, save.stateVersion)
    query.setString(4, save.payload)
    query.setString(5, save.campaignId.raw)
    query.setLong(6, expectedVersion)
}
