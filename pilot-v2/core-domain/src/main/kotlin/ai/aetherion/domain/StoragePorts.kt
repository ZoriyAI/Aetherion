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

/** Weapon training categories from the catalog; never inferred from an identifier or label. */
enum class WeaponCategory { SIMPLE_MELEE, MARTIAL_MELEE, SIMPLE_RANGED, MARTIAL_RANGED }

data class CatalogFacts(val equipment: EquipmentFacts? = null, val monster: MonsterFacts? = null, val spell: SpellFacts? = null)

data class CatalogRecord(
    val id: BlueprintId,
    val domain: CatalogDomain,
    val admission: CatalogAdmission,
    val magicNature: MagicNature,
    val facts: CatalogFacts,
    val category: WeaponCategory? = null,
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

    /** Accepted records in ascending canonical ID order; this alone does not authorize execution. */
    fun listAccepted(domain: CatalogDomain): List<CatalogRecord>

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

    /** Append after saving the same revision, or IMPORT an unjournaled save before updating it. */
    fun appendEvent(id: CampaignId, event: CampaignEvent)

    /** Ordered ascending, with revisions in (after, through]. Use after = -1 to include revision zero. */
    fun history(id: CampaignId, after: Long, through: Long): List<CampaignEvent>
}

interface CampaignStoragePort : CampaignTransaction {
    /** Stable internal game identity; null until the first CREATE/IMPORT has been recorded. */
    fun gameId(id: CampaignId): String?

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
