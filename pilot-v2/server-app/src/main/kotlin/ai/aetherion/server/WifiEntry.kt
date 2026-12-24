package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.MaterialId
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.PartId
import ai.aetherion.domain.WorldEntity
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.observer.IdentityKnowledge
import ai.aetherion.observer.ItemInspection
import ai.aetherion.observer.MagicDetection
import ai.aetherion.skin.SkinLocale
import ai.aetherion.skin.SkinnedObserverView
import com.fasterxml.jackson.annotation.JsonInclude
import com.fasterxml.jackson.databind.ObjectMapper
import java.nio.file.Files
import java.nio.file.Path
import java.util.UUID

/** An operator command for one isolated fixture. No game state or recipe is returned. */
object WifiEntry {
    @JvmStatic
    fun main(args: Array<String>) {
        require(args.size in 3..4)
        val directory = Files.createDirectories(Path.of(args[1]))
        val observer = ActorId(args[2])
        val id = CampaignId("entry")
        SqliteCatalogAdapter(Path.of(args[0]), expectedCatalogHash()).use { catalog ->
            SqliteCampaignStorageAdapter(directory.resolve("campaigns.sqlite"), directory.resolve("backups")).use { saves ->
                val session = ItemSession(catalog, saves)
                val table = open(session, saves, id, observer, args.getOrNull(3))
                val mapper = ObjectMapper().setSerializationInclusion(JsonInclude.Include.NON_NULL)
                println(mapper.writeValueAsString(entryView(table, observer)))
            }
        }
    }

    private fun open(
        session: ItemSession,
        saves: SqliteCampaignStorageAdapter,
        id: CampaignId,
        observer: ActorId,
        recipe: String?,
    ): ItemTable {
        if (recipe == null || saves.load(id) != null) return session.resume(id)
        require(observer == ActorId("p1"))
        return session.create(id, reviewedGrant(Path.of(recipe)), operatorScene())
    }

    internal fun operatorScene(): List<WorldEntity> = ObjectMapper().readTree(resource("/wifi-scene.json")).required("objects").map {
        val material = MaterialId(requireNotNull(it.required("body").textValue()))
        val body = MaterialPartsComponent(mapOf(PartId("body") to material))
        WorldEntity(EntityId(requireNotNull(it.required("id").textValue())), components = listOf(body))
    }

    internal fun reviewedGrant(path: Path): ItemGrant {
        require(Files.size(path) in 1..65536)
        val recipe = Files.readString(path)
        val components = ObjectMapper().readTree(recipe).required("components")
        require(components.single { it.path("type").textValue() == "MagicStateComponent" }.required("nature").textValue() == "CONFIRMED_NO")
        val equip = components.any { it.path("type").textValue() == "EquippableComponent" }
        val known = EntityKnowledge(IdentityKnowledge.IDENTIFIED, MagicDetection.CONFIRMED_NONMAGICAL)
        val owner = Seat(ActorId("p1"), HitPoints(10), CharacterLevel(1), emptySet(), known)
        val guest = Seat(ActorId("p2"), HitPoints(10), CharacterLevel(1), emptySet(), EntityKnowledge())
        return ItemGrant(owner.id, EntityRef(UUID.randomUUID().toString()), listOf(owner, guest), recipe, equip)
    }
}

internal data class EntryLabel(val name: String, val description: String)
internal data class EntryDetails(val inspection: ItemInspection, val bright: Int?, val dim: Int?, val detection: String)
internal data class EntryView(val version: Long, val labels: Map<String, EntryLabel>, val details: EntryDetails?)

internal fun entryView(table: ItemTable, observer: ActorId): EntryView {
    val labels = mutableMapOf<String, EntryLabel>()
    var details: EntryDetails? = null
    val output = ObserverOutputPort { view: SkinnedObserverView ->
        val entity = view.entities.single()
        val source = entity.source
        labels[view.locale.name] = EntryLabel(entity.displayName, entity.description)
        details = source.inspection?.let {
            EntryDetails(it, source.visibleLightBrightFt?.value, source.visibleLightDimFt?.value, source.magicDetection.name)
        }
    }
    SkinLocale.entries.forEach { table.present(observer, it, output) }
    return EntryView(table.stateVersion, labels, details)
}
