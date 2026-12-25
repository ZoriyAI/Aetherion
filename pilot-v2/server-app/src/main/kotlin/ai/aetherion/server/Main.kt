package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.observer.IdentityKnowledge
import ai.aetherion.skin.SkinLocale
import java.nio.file.Files
import java.nio.file.Path
import java.util.UUID

/** Local operator console for stage one. The network protocol has its own acceptance stage. */
fun main(args: Array<String>) {
    if (args.firstOrNull() == "--wifi-view") return WifiEntry.main(args.drop(1).toTypedArray())
    if (args.firstOrNull() == "--inspect") return inspectRules(args)
    if (args.firstOrNull() == "--breath") return replayBreath(args)
    if (args.firstOrNull() == "--replay") return replayStrike(args)
    if (args.firstOrNull() == "--phone") return phoneConsole(args)
    if (args.firstOrNull() == "--passage") return passageConsole(args)
    if (args.firstOrNull() == "--rest") return restConsole(args)
    if (args.firstOrNull() == "--situation") return situationConsole(args)
    itemConsole(args)
}

private fun itemConsole(args: Array<String>) {
    require(args.size in 5..6) { "catalog-file save-directory campaign-id observer-id RU|EN [new-recipe-file]" }
    val directory = Files.createDirectories(Path.of(args[1]))
    val id = CampaignId(args[2])
    val observer = ActorId(args[3])
    val language = SkinLocale.valueOf(args[4])
    SqliteCatalogAdapter(Path.of(args[0]), expectedCatalogHash()).use { catalog ->
        SqliteCampaignStorageAdapter(directory.resolve("campaigns.sqlite"), directory.resolve("backups")).use { saves ->
            val session = ItemSession(catalog, saves)
            val table = openTable(session, id, args.getOrNull(5))
            table.present(observer, language, console)
        }
    }
}

private fun openTable(session: ItemSession, id: CampaignId, recipe: String?): ItemTable =
    if (recipe == null) session.resume(id) else session.create(id, demoGrant(Path.of(recipe)))

private val console = ObserverOutputPort { view ->
    view.entities.forEach { println(it.displayName + " — " + it.description) }
}

/** A two-seat diagnostic fixture, separated from both the application service and the rules. */
private fun demoGrant(recipe: Path): ItemGrant {
    require(Files.size(recipe) <= 65536)
    val owner = Seat(ActorId("p1"), HitPoints(10), CharacterLevel(1), emptySet(), EntityKnowledge(IdentityKnowledge.IDENTIFIED))
    val guest = Seat(ActorId("p2"), HitPoints(10), CharacterLevel(1), emptySet(), EntityKnowledge())
    return ItemGrant(owner.id, EntityRef(UUID.randomUUID().toString()), listOf(owner, guest), Files.readString(recipe), true)
}
