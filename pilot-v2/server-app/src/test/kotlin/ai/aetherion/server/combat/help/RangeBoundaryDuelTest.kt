package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.rules.DistanceMetric
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A projected whole-foot label must never grant a strike. */
internal class RangeBoundaryDuelTest : CampaignCureFixture() {
    @Test
    fun integerDisplayCannotReduceTheActualDistanceToAnEnemy() {
        val sheet = cureSheet(ClassBasis.FIGHTER, prepared = false)
        val start = begin(sheet).frame
        val profile = CampaignBattleProfile(catalog)
        val view = CampaignBattleView(sheet, profile, 30)
        val units = start.state.fighters
        val hero = units.getValue(sheet.hero).tweaked(point = Point3(0.0, 0.0, 0.0))
        fun legal(point: Point3): List<String> {
            val enemy = units.getValue(profile.npc).tweaked(point = point)
            val fighters = units + (sheet.hero to hero) + (profile.npc to enemy)
            return view.legal(start.copy(state = start.state.copy(fighters = fighters, metric = DistanceMetric.EUCLIDEAN_3D)))
        }
        assertTrue("STRIKE" in legal(Point3(3.0, 4.0, 0.0)))
        assertFalse("STRIKE" in legal(Point3(3.0, 4.0, 1e-8)))
        assertFalse("STRIKE" in legal(Point3(5.9, 0.0, 0.0)))
    }
}
