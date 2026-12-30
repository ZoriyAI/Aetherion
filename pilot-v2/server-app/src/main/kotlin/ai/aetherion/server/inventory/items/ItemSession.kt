package ai.aetherion.server

import ai.aetherion.ai.AiRecipePort
import ai.aetherion.ai.NetworkntAiRecipeAdapter
import ai.aetherion.ai.RecipeContext
import ai.aetherion.ai.RecipeResult
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.SaveMigration
import ai.aetherion.domain.StorageFailure
import ai.aetherion.domain.WorldEntity
import ai.aetherion.rules.CharacterHealth
import ai.aetherion.rules.DwarvenToughnessModifier
import ai.aetherion.rules.TableEngine

class ItemSession(
    catalog: CatalogRepository,
    private val storage: CampaignStoragePort,
    private val recipes: AiRecipePort = NetworkntAiRecipeAdapter(),
    private val blueprints: BlueprintPort = CatalogBlueprints(catalog),
    private val codec: GrantCodecPort = JacksonGrantAdapter(),
    private val snapshots: CampaignSnapshotCodecPort = JacksonCampaignSnapshotAdapter(),
) {
    private val catalogFileSha256 = catalog.identity.fileSha256
    private val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
    private val table = TableEngine()
    private val health = CharacterHealth(listOf(DwarvenToughnessModifier))
    private val engineVersion = "2.0-stage1"

    fun create(id: CampaignId, grant: ItemGrant, scene: List<WorldEntity> = emptyList()): ItemTable {
        val snapshot = prepare(id, grant, 1L, scene)
        storage.save(snapshot.saved())
        return snapshot.table()
    }

    fun resume(id: CampaignId): ItemTable = load(id).table()

    /** Server-owned adjudicated state, never a client command or outgoing projection. */
    fun checkpoint(id: CampaignId, state: CampaignState, expectedVersion: Long): ItemTable {
        val previous = storage.load(id) ?: throw SessionRefused(SessionRefused.Reason.INVALID_STATE)
        if (previous.saveSchemaVersion != 2) throw StorageFailure.Integrity("Legacy save requires explicit snapshot migration")
        val original = restore(previous)
        if (original.stateVersion != expectedVersion) throw StorageFailure.Conflict("Campaign state version conflict")
        val next = original.copy(state = state, stateVersion = Math.addExact(expectedVersion, 1L))
        storage.save(next.saved(), expectedVersion)
        return next.table()
    }

    /** Apply only through backup-aware CampaignStorage migration; resume itself never writes. */
    fun snapshotMigration(): SaveMigration = object : SaveMigration {
        override val fromVersion = 1
        override val toVersion = 2
        override fun migrate(save: CampaignSave): CampaignSave {
            require(save.saveSchemaVersion == fromVersion)
            return restore(save).saved()
        }
    }

    private fun load(id: CampaignId): CampaignSnapshot = restore(
        storage.load(id) ?: throw SessionRefused(SessionRefused.Reason.INVALID_STATE),
    ).also { require(it.campaignId == id) }

    private fun restore(save: CampaignSave): CampaignSnapshot {
        if (save.pin != pin) throw SessionRefused(SessionRefused.Reason.WRONG_SNAPSHOT)
        if (save.engineVersion != engineVersion) throw SessionRefused(SessionRefused.Reason.INVALID_STATE)
        return when (save.saveSchemaVersion) {
            1 -> prepare(save.campaignId, codec.decode(save.payload), save.stateVersion)
            2 -> snapshots.decode(save).also {
                if (it.catalogFileSha256 != catalogFileSha256) throw SessionRefused(SessionRefused.Reason.WRONG_SNAPSHOT)
            }
            else -> throw SessionRefused(SessionRefused.Reason.INVALID_STATE)
        }
    }

    private fun prepare(id: CampaignId, grant: ItemGrant, version: Long, scene: List<WorldEntity> = emptyList()): CampaignSnapshot {
        val context = RecipeContext(BlueprintId("generated:" + grant.publicRef.raw))
        val recipe = recipes.decode(grant.recipe, context) as? RecipeResult.Accepted
            ?: throw SessionRefused(SessionRefused.Reason.INVALID_RECIPE)
        val blueprint = blueprints.resolve(recipe)
        val roster = grant.seats.map {
            val hp = health.maximum(it.level, it.baseHp, it.traits)
            ActorStateCodec.restore(it.id, hp, hp)
        }
        val instance = EntityId("item:" + grant.publicRef.raw)
        val created = table.spawn(CampaignState(roster, scene), blueprint, instance).accepted()
        val state = if (grant.equip) table.equip(created, grant.owner, instance).accepted() else created
        return CampaignSnapshot(id, pin, catalogFileSha256, version, state, instance, grant, recipe.skin).also { it.validate() }
    }

    private fun CampaignSnapshot.saved(): CampaignSave =
        CampaignSave(campaignId, 2, engineVersion, pin, stateVersion, snapshots.encode(this))

    private fun CampaignSnapshot.table(): ItemTable = ItemTable(this, table)

    private fun CommandResult.accepted(): CampaignState =
        (this as? CommandResult.Accepted)?.state ?: throw SessionRefused(SessionRefused.Reason.INVALID_STATE)
}
