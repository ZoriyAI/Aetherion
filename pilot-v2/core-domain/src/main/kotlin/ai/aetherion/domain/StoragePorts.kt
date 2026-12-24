package ai.aetherion.domain

@JvmInline
value class Sha256(val raw: String) {
    init {
        require(raw.length == 64 && raw.all { it in '0'..'9' || it in 'a'..'f' })
    }
}

@JvmInline
value class LegacyCatalogKey(val raw: String) {
    init {
        require(raw.isNotBlank())
    }
}

enum class CatalogDomain { SPELL, GEAR, MAGIC_ITEM, ARMOR, WEAPON, MONSTER, RULE_TAXONOMY }

enum class CatalogAdmission { ACCEPTED, REFERENCE, REJECTED }

data class EquipmentFacts(
    val baseCostCp: Long?,
    val weightLb: Pounds?,
    val baseAc: ArmorClass?,
    val damageDice: String?,
    val fixedDamage: Int?,
    val mastery: String?,
    val weapon: WeaponFacts? = null,
)

data class MonsterFacts(
    val challengeRating: Double,
    val armorClass: ArmorClass,
    val hitPoints: HitPoints,
    val walk: Feet?,
    val swim: Feet?,
    val fly: Feet?,
)

data class SpellFacts(val circle: Int, val ritual: Boolean, val concentration: Boolean, val castingTime: String? = null)

data class CatalogFacts(val equipment: EquipmentFacts? = null, val monster: MonsterFacts? = null, val spell: SpellFacts? = null)

data class CatalogRecord(
    val id: BlueprintId,
    val domain: CatalogDomain,
    val admission: CatalogAdmission,
    val magicNature: MagicNature,
    val facts: CatalogFacts,
)

sealed interface AliasResolution {
    data object NotFound : AliasResolution

    data class Unique(val id: BlueprintId) : AliasResolution

    class Ambiguous(candidates: List<BlueprintId>) : AliasResolution {
        val candidates: List<BlueprintId> = StorageSnapshotList(candidates)

        init {
            require(this.candidates.size > 1)
        }

        override fun equals(other: Any?): Boolean = this === other || (other is Ambiguous && candidates == other.candidates)

        override fun hashCode(): Int = candidates.hashCode()
    }
}

private class StorageSnapshotList<T>(items: List<T>) : AbstractList<T>() {
    private val snapshot = items.toList()
    override val size: Int get() = snapshot.size

    override fun get(index: Int): T = snapshot[index]
}

data class CatalogIdentity(val fileSha256: Sha256, val snapshotSha256: Sha256, val registrySha256: Sha256)

data class CatalogDiagnostics(val entityCount: Long, val bookCount: Long, val aliasCount: Long, val aliasResolutions: Long)

interface CatalogRepository {
    val identity: CatalogIdentity

    fun findRecord(id: BlueprintId): CatalogRecord?

    fun resolveAlias(key: LegacyCatalogKey): AliasResolution

    fun diagnostics(): CatalogDiagnostics
}

data class CampaignCatalogPin(val snapshotSha256: Sha256, val registrySha256: Sha256)

data class CampaignSave(
    val campaignId: CampaignId,
    val saveSchemaVersion: Int,
    val engineVersion: String,
    val pin: CampaignCatalogPin,
    val stateVersion: Long,
    val payload: String,
) {
    init {
        require(saveSchemaVersion > 0 && engineVersion.isNotBlank() && stateVersion >= 0)
    }
}

interface CampaignTransaction {
    fun load(id: CampaignId): CampaignSave?

    /** Null expectedVersion means create only. Updates must advance by exactly one. */
    fun save(save: CampaignSave, expectedVersion: Long? = null)
}

interface CampaignStoragePort : CampaignTransaction {
    fun <T> transaction(action: (CampaignTransaction) -> T): T
}

interface SaveMigration {
    val fromVersion: Int
    val toVersion: Int

    fun migrate(save: CampaignSave): CampaignSave
}

sealed class StorageFailure(message: String, cause: Throwable? = null) : RuntimeException(message, cause) {
    class Integrity(message: String, cause: Throwable? = null) : StorageFailure(message, cause)

    class Conflict(message: String) : StorageFailure(message)

    class Unavailable(message: String, cause: Throwable) : StorageFailure(message, cause)
}
