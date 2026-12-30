package ai.aetherion.rules

import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.DamageDice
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
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** PHB 2024 pp. 203, 213: equipment grip and additional-attack permission are distinct. */
class OffHandEquipmentTest {
    private val fixture = StateInvariantFixtures
    private val engine = TableEngine()

    @Test
    fun `one handed versatile weapon equips beside a different main hand weapon`() {
        val main = weapon("first", 1, EquipSlot.MAIN_HAND)
        val off = weapon("second", 1, EquipSlot.MAIN_HAND, versatile = true)
        val state = CampaignState(listOf(fixture.actor()), listOf(main, off))
        val first = accepted(engine.equip(state, fixture.actorId, main.id))
        val both = accepted(engine.equip(first, fixture.actorId, off.id, EquipSlot.OFF_HAND))
        assertEquals(listOf(main.id, off.id), engine.actions(both, fixture.actorId).map { it.sourceEntityId })
        assertEquals(Hands(1), both.entities[1].get<EquippableComponent>()?.handsRequired)
        assertEquals(DieSides(10), both.entities[1].get<WeaponComponent>()?.versatileDamage?.sides)
        StateInvariantChecker().check(both)
    }

    @Test
    fun `nonlight off hand blueprint validates and equips through real engine`() {
        val entity = weapon("off", 1, EquipSlot.OFF_HAND)
        assertTrue(AiRecipeValidator.validate(entity.components, isStaticTemplate = true).valid)
        val initial = CampaignState(listOf(fixture.actor()), listOf(entity))
        val equipped = accepted(engine.equip(initial, fixture.actorId, entity.id))
        assertEquals(EquipSlot.OFF_HAND, equipped.entities.single().get<EquippableComponent>()?.slot)
    }

    @Test
    fun `one handed off hand template can be equipped in main hand`() {
        val entity = weapon("switch", 1, EquipSlot.OFF_HAND)
        val state = CampaignState(listOf(fixture.actor()), listOf(entity))
        val equipped = accepted(engine.equip(state, fixture.actorId, entity.id, EquipSlot.MAIN_HAND))
        assertEquals(EquipSlot.MAIN_HAND, equipped.entities.single().get<EquippableComponent>()?.slot)
        assertEquals(EquipSlot.OFF_HAND, entity.get<EquippableComponent>()?.slot)
    }

    @Test
    fun `two handed weapon cannot enter off hand even when marked light`() {
        val entity = weapon("two", 2, EquipSlot.MAIN_HAND, light = true)
        val state = CampaignState(listOf(fixture.actor()), listOf(entity))
        rejects(state, entity.id, EquipSlot.OFF_HAND)
        val invalid = entity.withComponent(EquippableComponent(EquipSlot.OFF_HAND, Hands(2)))
        assertTrue(!AiRecipeValidator.validate(invalid.components, isStaticTemplate = true).valid)
        assertThrows(IllegalArgumentException::class.java) { StateInvariantChecker().check(CampaignState(state.actors, listOf(invalid))) }
    }

    @Test
    fun `shield occupies other hand and two handed main weapon prevents second equipment`() {
        val shield = fixture.equipment("shield", 1, EquipSlot.OFF_HAND, fixture.actorId)
        val main = weapon("main", 1, EquipSlot.MAIN_HAND)
        val extra = weapon("extra", 1, EquipSlot.MAIN_HAND)
        val state = CampaignState(listOf(fixture.actor()), listOf(shield, main, extra))
        val full = accepted(engine.equip(state, fixture.actorId, main.id))
        rejects(full, extra.id, EquipSlot.OFF_HAND)
        val two = weapon("two", 2, EquipSlot.MAIN_HAND)
        rejects(CampaignState(state.actors, listOf(shield, two)), two.id, EquipSlot.MAIN_HAND)
    }

    @Test
    fun `off hand cannot accept second item and grip mismatch still rejects`() {
        val first = weapon("first", 1, EquipSlot.OFF_HAND)
        val second = weapon("second", 1, EquipSlot.OFF_HAND)
        val state = CampaignState(listOf(fixture.actor()), listOf(first, second))
        rejects(accepted(engine.equip(state, fixture.actorId, first.id)), second.id, EquipSlot.OFF_HAND)
        val invalid = first.withComponent(EquippableComponent(EquipSlot.OFF_HAND, Hands(2)))
        assertTrue(!AiRecipeValidator.validate(invalid.components, isStaticTemplate = true).valid)
    }

    private fun weapon(id: String, hands: Int, slot: EquipSlot, light: Boolean = false, versatile: Boolean = false): WorldEntity =
        WorldEntity(
            EntityId(id),
            components = listOf(
                WeaponComponent(
                    WeaponId("test-weapon"),
                    DiceCount(1),
                    DieSides(8),
                    DamageType.SLASHING,
                    Hands(hands),
                    light = light,
                    properties = if (versatile) setOf(WeaponProperty.VERSATILE) else emptySet(),
                    versatileDamage = if (versatile) DamageDice(DiceCount(1), DieSides(10)) else null,
                ),
                EquippableComponent(slot, Hands(hands)),
            ),
        )

    private fun accepted(result: CommandResult): CampaignState = assertInstanceOf(CommandResult.Accepted::class.java, result).state

    private fun rejects(state: CampaignState, entityId: EntityId, slot: EquipSlot) {
        val result = assertInstanceOf(CommandResult.Rejected::class.java, engine.equip(state, fixture.actorId, entityId, slot))
        assertSame(state, result.state)
    }
}
