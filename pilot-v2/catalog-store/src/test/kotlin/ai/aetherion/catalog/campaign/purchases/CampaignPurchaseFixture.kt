package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.ObjectVersion
import java.nio.file.Files
import java.nio.file.Path

internal fun purchaseResidents() = listOf(
    ObjectVersion("resident:opening", "RESIDENT", null, null, "{}"),
    ObjectVersion("resident:second", "RESIDENT", null, null, "{}"),
)

internal fun purchaseImage(
    purchase: String = "{\"seller\":\"resident:opening\",\"priceCp\":200}",
    owner: String = "hero:p1",
    held: Boolean = false,
) = "{\"owner\":\"$owner\",\"held\":$held,\"ability\":\"STR\",\"purchase\":$purchase}"

internal fun purchasedWeapon(
    key: String = "item:operation-2",
    image: String? = purchaseImage(),
    basis: String? = "weapon:dagger",
    parent: String? = "hero:p1",
) = ObjectVersion(key, "WEAPON", basis, parent, image)

internal fun createPurchaseCampaign(storage: CampaignStoragePort, save: CampaignSave = sampleSave().copy(stateVersion = 1)) {
    storage.transaction {
        it.save(save)
        it.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = gearHeroes() + purchaseResidents()))
    }
}

internal fun appendPurchase(
    storage: CampaignStoragePort,
    image: ObjectVersion = purchasedWeapon(),
    revision: Long = 2,
    verb: String = "CONFIRM",
    save: CampaignSave = sampleSave().copy(stateVersion = 1),
) {
    storage.transaction {
        it.save(save.copy(stateVersion = revision), revision - 1)
        it.appendEvent(save.campaignId, historyEvent(revision, verb, objects = listOf(image)))
    }
}

internal fun withPurchaseCampaign(action: (Path, SqliteCampaignStorageAdapter) -> Unit) {
    val path = Files.createTempDirectory("aetherion-purchase-").resolve("save.sqlite")
    SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use {
        createPurchaseCampaign(it)
        action(path, it)
    }
}
