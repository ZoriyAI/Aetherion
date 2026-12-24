package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.Hands
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WorldEntity
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LightAdditionalAttackRuleTest {
    @Test
    fun `different copies of same light weapon satisfy pair prerequisite without off hand slot`() {
        assertTrue(eligible(weapon("first", true), weapon("second", true)))
    }

    @Test
    fun `same light source cannot trigger its own additional attack`() {
        val source = weapon("same", true)
        assertFalse(eligible(source, source))
        assertFalse(eligible(source, weapon("same", true)))
    }

    @Test
    fun `both weapons must be light even when a nonlight weapon can be equipped`() {
        assertFalse(eligible(weapon("first", false), weapon("second", true)))
        assertFalse(eligible(weapon("first", true), weapon("second", false)))
        assertFalse(eligible(weapon("first", false), weapon("second", false)))
    }

    @Test
    fun `missing weapon and two handed weapon never satisfy Light prerequisite`() {
        assertFalse(eligible(WorldEntity(EntityId("shield")), weapon("second", true)))
        assertFalse(eligible(weapon("first", true), WorldEntity(EntityId("shield"))))
        assertFalse(eligible(weapon("first", true, 2), weapon("second", true)))
        assertFalse(eligible(weapon("first", true), weapon("second", true, 2)))
    }

    private fun eligible(first: WorldEntity, second: WorldEntity): Boolean = LightAdditionalAttackRule.hasEligibleWeaponPair(first, second)

    private fun weapon(id: String, light: Boolean, hands: Int = 1): WorldEntity = WorldEntity(
        EntityId(id),
        components = listOf(
            WeaponComponent(WeaponId("club"), DiceCount(1), DieSides(4), DamageType.BLUDGEONING, Hands(hands), light = light),
        ),
    )
}
