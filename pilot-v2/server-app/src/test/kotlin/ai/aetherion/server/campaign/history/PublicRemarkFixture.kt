package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import java.nio.file.Path

internal open class PublicRemarkFixture : CampaignPartyFixture() {
    protected fun remarkGame(): CampaignSessionV2 {
        assemble(2)
        val initial = saved()
        val records = listOf(
            exchange("p2", "Выбираю дело.", MoveKind.FOLLOW),
            exchange("p1", "Я не участвую."),
            exchange("p2", "Собеседник предлагает иное условие."),
            exchange("p2", "Я предлагаю обсудить другой способ."),
            exchange("p1", "Я ещё подумаю."),
        )
        return initial.copy(base = initial.base.copy(story = initial.base.story.copy(history = records)))
    }

    private fun exchange(seat: String, words: String, kind: MoveKind = MoveKind.FREE) = Exchange(
        HeroLine(seat, kind, ThreadName.SIDE.takeIf { kind == MoveKind.FOLLOW }, words),
        Narration(NarrationKind.SCENE, "Слова услышаны.", "Собеседник ждёт."),
    )

    protected fun validate(game: CampaignSessionV2) {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            game.validate(CampaignBattle(catalog, DicePort { error("Remark validation must not roll dice") }))
        }
    }

    protected fun privateAt(game: CampaignSessionV2, position: Int): CampaignSessionV2 = game.copy(
        journey = CampaignJourney(
            deeds = listOf(DirectAid(game.base.receipts.first(), 1L, position, FIRST_PLACE, ResidentKey.OPENING)),
        ),
    )
}
