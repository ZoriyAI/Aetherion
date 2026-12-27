package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignWindIntegrityTest : CampaignSecondWindFixture() {
    @Test
    fun reloadingRecomputesTheFailedCheckAndRejectsInventedDiceWithoutRolling() {
        launchVeteran()
        beginCheck()
        faces.add(3)
        send(CampaignVerb.ROLL)
        val pending = saved()
        val window = requireNotNull(pending.tacticalMind)
        checkIntegrity { engine ->
            pending.validate(engine)
            val forged = listOf(
                window.copy(total = 5),
                window.copy(dice = listOf(3, 4)),
                window.copy(roll = 15, dice = listOf(15), total = 15),
            )
            for (entry in forged) {
                assertThrows(IllegalArgumentException::class.java) { pending.copy(tacticalMind = entry).validate(engine) }
            }
        }
    }

    @Test
    fun paidSuccessCannotBeReopenedWithFullStockOrADifferentDie() {
        launchVeteran()
        beginCheck()
        faces.addAll(listOf(3, 9))
        send(CampaignVerb.ROLL)
        val pending = saved()
        mind(true)
        val settled = saved()
        val result = requireNotNull(settled.mindResult)
        checkIntegrity { engine ->
            settled.validate(engine)
            assertThrows(IllegalArgumentException::class.java) { settled.copy(actors = pending.actors).validate(engine) }
            assertThrows(IllegalArgumentException::class.java) { settled.copy(mindResult = result.copy(face = 6)).validate(engine) }
            assertThrows(IllegalArgumentException::class.java) { settled.copy(mindResult = result.copy(spent = false)).validate(engine) }
            assertThrows(IllegalArgumentException::class.java) { settled.copy(tacticalMind = pending.tacticalMind).validate(engine) }
        }
    }

    private fun checkIntegrity(block: (CampaignBattle) -> Unit) {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            block(CampaignBattle(catalog, DicePort { error("Save validation rolled a new die") }))
        }
    }
}
