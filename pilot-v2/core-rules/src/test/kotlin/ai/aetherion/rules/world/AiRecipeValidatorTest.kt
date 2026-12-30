package ai.aetherion.rules

import ai.aetherion.domain.ActionProvider
import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Component
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Hands
import ai.aetherion.domain.LegalAction
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.Pounds
import ai.aetherion.domain.Rounds
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.rules.AiRecipeValidator.Rejection
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestFactory

class AiRecipeValidatorTest {
    private val weapon = WeaponComponent(WeaponId("club"), DiceCount(1), DieSides(4), DamageType.BLUDGEONING, Hands(1))
    private val equip = EquippableComponent(EquipSlot.MAIN_HAND, Hands(1))

    @Test
    fun `legal typed components pass without being changed`() {
        val components = listOf(weapon, equip, LightEmitterComponent(Feet(20), Feet(40)))
        assertTrue(AiRecipeValidator.validate(components, true).valid)
        assertEquals(DiceCount(1), weapon.diceCount)
    }

    @TestFactory
    fun `typed boundary rejects forbidden mechanics`(): List<DynamicTest> = cases().map { (name, expected, components) ->
        DynamicTest.dynamicTest(name) {
            val result = AiRecipeValidator.validate(components, true)
            assertFalse(result.valid)
            assertTrue(expected in result.errors, result.toString())
        }
    }

    private fun cases(): List<Triple<String, Rejection, List<Component>>> = listOf(
        Triple("empty", Rejection.EMPTY_COMPONENTS, emptyList()),
        Triple("duplicate kind", Rejection.DUPLICATE_COMPONENT, listOf(weapon, weapon.copy(weaponId = WeaponId("mace")))),
        Triple("13 components", Rejection.TOO_MANY_COMPONENTS, List(13) { weapon }),
        Triple("tier overflow", Rejection.WEAPON_DICE_OUT_OF_TIER_BOUNDS, listOf(weapon.copy(diceCount = DiceCount(99)))),
        Triple("d20", Rejection.INVALID_WEAPON_DIE_SIDES, listOf(weapon.copy(diceSides = DieSides(20)))),
        Triple("hand mismatch", Rejection.INCONSISTENT_WEAPON_EQUIPMENT, listOf(weapon, equip.copy(handsRequired = Hands(2)))),
        Triple("body cannot hold hands", Rejection.INVALID_EQUIPMENT_SLOT, listOf(equip.copy(slot = EquipSlot.BODY))),
        Triple("light limit", Rejection.LIGHT_RADIUS_OUT_OF_BOUNDS, listOf(LightEmitterComponent(Feet(121), Feet(40)))),
        Triple(
            "expired template light",
            Rejection.STATIC_TEMPLATE_DYNAMIC_STATE,
            listOf(LightEmitterComponent(Feet(20), Feet(40), Rounds(1))),
        ),
        Triple("equipped template", Rejection.STATIC_TEMPLATE_DYNAMIC_STATE, listOf(equip.copy(equippedBy = ActorId("hero")))),
        Triple(
            "active magic",
            Rejection.ACTIVE_MAGIC_FORBIDDEN,
            listOf(MagicStateComponent(MagicNature.CONFIRMED_YES, ActiveMagicState.ACTIVE)),
        ),
        Triple(
            "suppressed template",
            Rejection.STATIC_TEMPLATE_DYNAMIC_STATE,
            listOf(MagicStateComponent(MagicNature.UNKNOWN, suppressed = true)),
        ),
        Triple(
            "filled template",
            Rejection.STATIC_TEMPLATE_DYNAMIC_STATE,
            listOf(ContainerComponent(Pounds(10.0), listOf(EntityId("one")))),
        ),
    )

    @Test
    fun `invalid construction is rejected before a component exists`() {
        assertThrows(IllegalArgumentException::class.java) { MaterialPartsComponent(emptyMap()) }
        assertThrows(IllegalArgumentException::class.java) {
            ContainerComponent(Pounds(10.0), listOf(EntityId("one"), EntityId("one")))
        }
        assertThrows(IllegalArgumentException::class.java) {
            weapon.copy(normalRangeFt = Feet(30), longRangeFt = Feet(10))
        }
    }

    @Test
    fun `all instances are checked rather than first instance only`() {
        val result = AiRecipeValidator.validate(listOf(weapon, weapon.copy(diceCount = DiceCount(99))), true)
        assertTrue(Rejection.DUPLICATE_COMPONENT in result.errors)
        assertTrue(Rejection.WEAPON_DICE_OUT_OF_TIER_BOUNDS in result.errors)
    }

    @Test
    fun `unapproved polymorphic components are rejected`() {
        val provider = object : ActionProvider {
            override fun offeredActions(actorId: ActorId): List<LegalAction> = emptyList()
        }
        assertTrue(Rejection.UNSUPPORTED_COMPONENT in AiRecipeValidator.validate(listOf(provider), true).errors)
    }

    @Test
    fun `active effects stay forbidden when caller supplies runtime flag`() {
        val result = AiRecipeValidator.validate(listOf(MagicStateComponent(MagicNature.CONFIRMED_YES, ActiveMagicState.ACTIVE)), false)
        assertTrue(Rejection.ACTIVE_MAGIC_FORBIDDEN in result.errors)
    }
}
