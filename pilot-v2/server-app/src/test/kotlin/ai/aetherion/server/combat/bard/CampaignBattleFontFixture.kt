package ai.aetherion.server

import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Counter
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.ReviewedBlueprints

/** Builds exhausted Bard stocks using the sheet's real maximum and the same bounded field as production. */
internal abstract class CampaignBattleFontFixture : ExtraAttackBattleFixture() {
    protected fun spent(frame: CampaignBattleFrame, sheet: CharacterSheet, left: Int) = frame.withUnit(sheet.hero) {
        it.tweaked(resources = it.resources + (Resource(Pool.BARDIC_INSPIRATION) to Counter(left, requireNotNull(sheet.bardic).maximum)))
    }

    protected fun field(sheet: CharacterSheet, frame: CampaignBattleFrame) = PartyField(
        mapOf(sheet.hero to sheet, ally.hero to ally),
        mapOf(sheet.hero to 30, ally.hero to 30),
        profile,
        frame.state,
        emptyMap(),
        0,
        mapOf(sheet.hero to requireNotNull(sheet.bardic)),
    ) { CombatEngine(catalog, ReviewedBlueprints { null }, it) }
}
