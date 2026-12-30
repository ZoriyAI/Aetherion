package ai.aetherion.server

import ai.aetherion.domain.DieSides
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** A bad tape cannot borrow dice, expose the recorded value or become a successful retry. */
internal class RecordedRollMismatchTest {
    @Test
    fun missingExtraWrongAndOutOfRangeFacesFailWithAClosedDiagnostic() {
        val first = ThrownFace(6, 3)
        val cases = listOf(emptyList(), listOf(first, first), listOf(ThrownFace(20, 3)), listOf(ThrownFace(6, 7)))
        val rows = mutableListOf<String>()
        val diagnostic = CampaignDiagnostic { rows.add(it) }
        for (record in cases) {
            repeat(2) {
                val mismatch = assertThrows(RecordedRollMismatch::class.java) {
                    replayFaces(record) { it.roll(DieSides(6)) }
                }
                diagnostic.unavailable(mismatch)
            }
        }
        assertEquals(List(8) { "CAMPAIGN_FAILURE reason=DICE_REPLAY lastRole=NONE" }, rows)
        assertEquals(3, replayFaces(listOf(first)) { it.roll(DieSides(6)) })
    }
}
