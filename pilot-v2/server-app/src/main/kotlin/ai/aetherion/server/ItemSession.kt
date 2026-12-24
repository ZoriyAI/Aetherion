package ai.aetherion.server

import ai.aetherion.ai.AiRecipePort
import ai.aetherion.ai.NetworkntAiRecipeAdapter
import ai.aetherion.ai.RecipeContext
import ai.aetherion.ai.RecipeResult
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.LegalAction
import ai.aetherion.rules.CharacterHealth
import ai.aetherion.rules.DwarvenToughnessModifier
import ai.aetherion.rules.TableEngine
import ai.aetherion.skin.SkinLocale

class ItemSession(
    catalog: CatalogRepository,
    private val storage: CampaignStoragePort,
    private val recipes: AiRecipePort = NetworkntAiRecipeAdapter(),
    private val blueprints: BlueprintPort = CatalogBlueprints(catalog),
    private val codec: GrantCodecPort = JacksonGrantAdapter(),
) {
    private val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
    private val table = TableEngine()
    private val health = CharacterHealth(listOf(DwarvenToughnessModifier))
    private val engineVersion = "2.0-stage1"

    fun create(id: CampaignId, grant: ItemGrant): ItemTable {
        val prepared = restore(grant, 1L)
        storage.save(CampaignSave(id, 1, engineVersion, pin, 1L, codec.encode(grant)))
        return prepared
    }

    fun resume(id: CampaignId): ItemTable {
        val save = storage.load(id) ?: throw SessionRefused(SessionRefused.Reason.INVALID_STATE)
        if (save.pin != pin) throw SessionRefused(SessionRefused.Reason.WRONG_SNAPSHOT)
        if (save.engineVersion != engineVersion || save.saveSchemaVersion != 1) throw SessionRefused(SessionRefused.Reason.INVALID_STATE)
        return restore(codec.decode(save.payload), save.stateVersion)
    }

    private fun restore(grant: ItemGrant, version: Long): ItemTable {
        val context = RecipeContext(BlueprintId("generated:" + grant.publicRef.raw))
        val recipe = recipes.decode(grant.recipe, context) as? RecipeResult.Accepted
            ?: throw SessionRefused(SessionRefused.Reason.INVALID_RECIPE)
        val blueprint = blueprints.resolve(recipe)
        val roster = grant.seats.map {
            val hp = health.maximum(it.level, it.baseHp, it.traits)
            ActorState(it.id, hp, hp)
        }
        val instance = EntityId("item:" + grant.publicRef.raw)
        val created = table.spawn(CampaignState(roster), blueprint, instance).accepted()
        val state = if (grant.equip) table.equip(created, grant.owner, instance).accepted() else created
        return ItemTable(state, grant, ItemPresentation(recipe.skin), version, table)
    }

    private fun CommandResult.accepted(): CampaignState =
        (this as? CommandResult.Accepted)?.state ?: throw SessionRefused(SessionRefused.Reason.INVALID_STATE)
}

class ItemTable internal constructor(
    private val state: CampaignState,
    private val grant: ItemGrant,
    private val presentation: ItemPresentation,
    private val version: Long,
    private val engine: TableEngine,
) {
    fun present(observer: ActorId, locale: SkinLocale, output: ObserverOutputPort) {
        output.send(presentation.render(grant, state.entities.single(), observer, locale, version))
    }

    /** Internal adjudication query. Output ports never receive the mechanics or the campaign. */
    fun legalActions(actorId: ActorId): List<LegalAction> = engine.actions(state, actorId)
}
