package ai.aetherion.rules

import ai.aetherion.domain.ActionEconomy
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Hands
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WorldEntity
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class EquipmentIdentityAndSlotsTest {
    private val fixture = StateInvariantFixtures
    private val engine = TableEngine()

    @Test
    fun `two finger slots succeed and third ring rejects atomically`() {
        val rings = (1..3).map { fixture.equipment("ring-$it", 0, EquipSlot.FINGER) }
        val initial = CampaignState(listOf(fixture.actor()), rings)
        val first = accepted(engine.equip(initial, fixture.actorId, rings[0].id))
        val second = accepted(engine.equip(first, fixture.actorId, rings[1].id))
        val rejected = assertInstanceOf(CommandResult.Rejected::class.java, engine.equip(second, fixture.actorId, rings[2].id))
        assertSame(second, rejected.state)
        assertNull(rejected.state.entities[2].get<EquippableComponent>()?.equippedBy)
    }

    @Test
    fun `light weapon can move to off hand and identical weapons retain separate source identities`() {
        val entities = listOf(weapon("first", true), weapon("second", true))
        val initial = CampaignState(listOf(fixture.actor()), entities)
        val main = accepted(engine.equip(initial, fixture.actorId, entities[0].id))
        val both = accepted(engine.equip(main, fixture.actorId, entities[1].id, EquipSlot.OFF_HAND))
        val actions = engine.actions(both, fixture.actorId)
        assertEquals(listOf(EntityId("first"), EntityId("second")), actions.map { it.sourceEntityId })
        assertEquals(listOf(WeaponId("club"), WeaponId("club")), actions.map { it.weaponId })
        assertEquals(listOf(ActionEconomy.ACTION, ActionEconomy.ACTION), actions.map { it.economy })
        assertEquals(listOf(null, null), actions.map { it.targetEntityId })
        assertEquals(EquipSlot.MAIN_HAND, entities[1].get<EquippableComponent>()?.slot)
    }

    // PHB 2024 p. 213 (Light), p. 203 (Dual Wielder): holding is not an extra attack.
    @Test
    fun `nonlight offhand request succeeds without granting a bonus attack`() {
        val entity = weapon("mace", false)
        val state = CampaignState(listOf(fixture.actor()), listOf(entity))
        val equipped = accepted(engine.equip(state, fixture.actorId, entity.id, EquipSlot.OFF_HAND))
        assertEquals(EquipSlot.OFF_HAND, equipped.entities.single().get<EquippableComponent>()?.slot)
        assertEquals(listOf(ActionEconomy.ACTION), engine.actions(equipped, fixture.actorId).map { it.economy })
        assertNull(state.entities.single().get<EquippableComponent>()?.equippedBy)
    }

    @Test
    fun `fixed damage has no fictional dice and weapon properties are defensive snapshots`() {
        val properties = mutableSetOf(WeaponProperty.AMMUNITION, WeaponProperty.LOADING)
        val weapon =
            WeaponComponent(WeaponId("blowgun"), null, null, DamageType.PIERCING, Hands(1), properties = properties, fixedDamage = 1)
        properties.clear()
        assertEquals(setOf(WeaponProperty.AMMUNITION, WeaponProperty.LOADING), weapon.properties)
        assertNull(weapon.damage)
        assertNull(weapon.diceCount)
        assertNull(weapon.diceSides)
        assertEquals(weapon, weapon.copy())
        assertEquals(weapon.hashCode(), weapon.copy().hashCode())
        assertThrows(IllegalArgumentException::class.java) { weapon.copy(diceCount = DiceCount(1), diceSides = DieSides(1)) }
    }

    private fun weapon(id: String, light: Boolean): WorldEntity = WorldEntity(
        EntityId(id),
        components = listOf(
            WeaponComponent(WeaponId("club"), DiceCount(1), DieSides(4), DamageType.BLUDGEONING, Hands(1), light = light),
            EquippableComponent(EquipSlot.MAIN_HAND, Hands(1)),
        ),
    )

    private fun accepted(result: CommandResult): CampaignState = assertInstanceOf(CommandResult.Accepted::class.java, result).state
}
