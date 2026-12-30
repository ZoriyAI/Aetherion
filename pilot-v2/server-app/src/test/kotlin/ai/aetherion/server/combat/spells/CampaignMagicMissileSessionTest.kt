package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignMagicMissileSessionTest : CampaignCantripFixture() {
    @Test
    fun chosenDartsAndSlotAreReplayedFromTheReopenedCampaign() {
        select(ClassBasis.WIZARD, CampaignSpell.valueOf("MAGIC_MISSILE"))
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val key = "MAGIC_MISSILE:1:$target,$target,$target"
        assertTrue(key in legal())
        val operation = cmd(CampaignVerb.BATTLE, mapOf("order" to key))
        faces.addAll(listOf(1, 2, 4))
        val result = cast(key)
        val committed = saved()
        val step = requireNotNull(committed.party).decisions.single()
        assertEquals(key, step.key)
        assertEquals(listOf(ThrownFace(4, 1), ThrownFace(4, 2), ThrownFace(4, 4)), step.rolls)
        assertEquals(10, battleView(result)["damage"])
        assertEquals(listOf(1, 2, 4), battleView(result)["dice"])
        assertEquals(result, run(operation))
        assertEquals(result, run())
        assertEquals(committed, saved())
        assertEquals(1, committed.actor().slots.single().used)
        assertEquals(0, committed.actor().resources.single { it.pool == Pool.ACTION }.left)
        assertFalse(key in legal())
        assertThrows(IllegalArgumentException::class.java) { cast(key) }
        assertTrue(faces.isEmpty())
    }
}
