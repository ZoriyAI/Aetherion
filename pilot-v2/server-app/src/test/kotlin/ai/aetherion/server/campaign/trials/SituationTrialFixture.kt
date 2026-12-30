package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.Disclosure
import ai.aetherion.domain.ProcessId
import ai.aetherion.domain.ProcessKind
import ai.aetherion.observer.ProcessView
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path

internal open class SituationTrialFixture {
    @TempDir
    lateinit var directory: Path
    val seat = ActorId("p1")
    val base = CampaignId("original")
    val process = ProcessId("alert")
    val pin by lazy {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use {
            CampaignCatalogPin(it.identity.snapshotSha256, it.identity.registrySha256)
        }
    }

    fun useStore(block: (SqliteCampaignStorageAdapter) -> Unit) =
        SqliteCampaignStorageAdapter(directory.resolve("trial.sqlite"), directory.resolve("backups")).use(block)

    fun draft(n: Int): TableDraft = TableDraft(
        "p1",
        "Хотим узнать, куда пропадают припасы. Без обязательной драки.",
        listOf(
            WorldIdea("water", "p1", "Квартал у воды"),
            WorldIdea("record", if (n == 1) "p1" else "p2", "Есть две версии накладной"),
            WorldIdea("required-duel", "p1", "Обязательная дуэль"),
        ),
        setOf("required-duel"),
        setOf("water", "record"),
        (1..n).map { TrialHero("p$it", "Герой $it", ClassBasis.ROGUE, if (it == 1) "Посредник" else null) },
    )

    fun plan() = ProcessRecord(
        process.raw,
        ProcessKind.SCENE,
        "site",
        "bell",
        6,
        "alarm-given",
        mapOf("audible" to 2, "smoke-sighted" to 3, "false-alarm-verified" to -2),
        setOf("source-disabled"),
        listOf(MilestoneRecord(2, "listening"), MilestoneRecord(4, "checking")),
        Disclosure.VISIBLE,
        "mechanism-found",
    )

    fun event(turn: String, fact: String) = ReviewedOutcome(
        turn,
        "p1",
        "Проверить накладную без шума",
        "Прошу сверить обе копии на просвет",
        "site",
        "bell",
        fact,
        setOf("clerk"),
        null,
    )

    fun SituationReadback.reading() = (view(process, null) as ProcessView.Known).reading
}
