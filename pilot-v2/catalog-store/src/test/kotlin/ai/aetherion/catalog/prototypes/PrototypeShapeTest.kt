package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Rejects cross-component combinations not supported by the v1 interpreter before exposing library rows. */
class PrototypeShapeTest {
    private val fixture = PrototypeSnapshotFixture()

    @Test
    fun unsupportedV1CompositionsAreRejectedBeforeExposure() {
        listOf(
            "UPDATE spell SET casting_id=2 WHERE ordinal=0",
            "UPDATE spell SET casting_id=3 WHERE ordinal=1",
            "UPDATE spell SET casting_id=1 WHERE ordinal=4",
            "UPDATE spell SET casting_id=2 WHERE ordinal IN (5,6,9)",
            "UPDATE casting SET timing_id=3 WHERE circle=0",
            "UPDATE dice SET count=4 WHERE id IN (SELECT dice_id FROM effect WHERE family_id IN (2,3))",
            "UPDATE dice SET bonus=7 WHERE bonus=0",
        ).forEach { assertRejected(it) }
    }

    private fun assertRejected(sql: String) {
        val (changed, changedPin) = fixture.modified(sql)
        assertThrows(IllegalArgumentException::class.java) { PrototypeSnapshot.read(changed, changedPin) }
    }
}
