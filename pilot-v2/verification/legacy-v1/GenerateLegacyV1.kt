import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.observer.IdentityKnowledge
import ai.aetherion.server.ItemGrant
import ai.aetherion.server.ItemSession
import ai.aetherion.server.Seat
import ai.aetherion.server.expectedCatalogHash
import ai.aetherion.skin.SkinLocale
import java.nio.file.Files
import java.nio.file.Path

/** Compile and run ONLY with the unmodified 544da1c distribution classpath. */
fun main(args: Array<String>) {
    require(args.size == 3) { "historical-catalog output-directory recipe-directory" }
    val output = Files.createDirectories(Path.of(args[1]))
    val owner = ActorId("legacy-owner")
    val seats = listOf(
        Seat(owner, HitPoints(13), CharacterLevel(2), emptySet(), EntityKnowledge(IdentityKnowledge.IDENTIFIED)),
        Seat(ActorId("legacy-guest"), HitPoints(9), CharacterLevel(1), emptySet(), EntityKnowledge()),
    )
    SqliteCatalogAdapter(Path.of(args[0]), expectedCatalogHash()).use { catalog ->
        SqliteCampaignStorageAdapter(output.resolve("campaigns.sqlite"), output.resolve("backups")).use { storage ->
            val session = ItemSession(catalog, storage)
            listOf("key", "container", "weapon-light").forEachIndexed { index, name ->
                val id = CampaignId("legacy-" + name)
                val ref = EntityRef("00000000-0000-4000-8000-00000000000" + (index + 1))
                val recipe = Files.readString(Path.of(args[2]).resolve(name + ".json"))
                session.create(id, ItemGrant(owner, ref, seats, recipe, name == "weapon-light"))
                check(requireNotNull(storage.load(id)).saveSchemaVersion == 1)
                session.resume(id).present(owner, SkinLocale.EN) { println(it.entities.single().displayName) }
            }
        }
    }
}
