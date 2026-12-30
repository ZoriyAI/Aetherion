package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class FeatureNamesTest : CampaignCantripFixture() {
    @Test
    fun customNameSurvivesRestartWithoutChangingTheGrantedFeature() {
        val input = prepare(ClassBasis.FIGHTER)
        input.putObject("featureNames").put("SECOND_WIND", "Дыхание маяка")
        val result = send(CampaignVerb.SHEET, input)
        assertEquals(mapOf("SECOND_WIND" to "Дыхание маяка"), result["featureNames"])
        assertEquals(listOf("SECOND_WIND"), result["featureOptions"])
        assertEquals(result["featureNames"], run()["featureNames"])
        assertEquals("Дыхание маяка", saved().base.sheets.getValue("p1").featureNames?.get("SECOND_WIND"))
        assertEquals(ClassBasis.FIGHTER, saved().base.story.group.heroes.single().basis)
    }

    @Test
    fun aNameCannotGrantAnotherClassFeature() {
        val input = prepare(ClassBasis.FIGHTER)
        val before = run()
        input.putObject("featureNames").put("LAY_ON_HANDS", "Руки света")
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, input) }
        assertEquals(before, run())
    }
}
