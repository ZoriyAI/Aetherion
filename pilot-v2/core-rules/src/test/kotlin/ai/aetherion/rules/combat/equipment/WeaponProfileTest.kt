package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.AttackUse
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.Hands
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProfile
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.domain.WorldEntity
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class WeaponProfileTest {
    private val actor = ActorId("owner")

    @Test
    fun `catalog and runtime profiles share grip selection including changed type and dice`() {
        for (type in listOf(DamageType.SLASHING, DamageType.COLD)) {
            val facts = profileFacts(type, profileDice(2, 6), profileDice(3, 8))
            val component = facts.component()
            for (profile in listOf<WeaponProfile>(facts, component)) {
                assertTrue(WeaponGrip.versatile(profile))
                assertEquals(WeaponStrike(type, profileDice(2, 6), null), WeaponGrip.melee(profile, GripMode.ONE_HANDED))
                assertEquals(WeaponStrike(type, profileDice(3, 8), null), WeaponGrip.melee(profile, GripMode.TWO_HANDED))
            }
            assertEquals(WeaponGrip.melee(facts, GripMode.TWO_HANDED), WeaponGrip.strike(held(component, 2), actor, AttackUse.MELEE))
        }
    }

    @Test
    fun `different instances and repeated grip choices leave the shared base unchanged`() {
        val facts = profileFacts()
        val component = facts.component()
        val first = held(component, 1, "first")
        val second = held(component, 2, "second")
        val firstStrike = WeaponGrip.strike(first, actor, AttackUse.MELEE)
        assertEquals(WeaponGrip.melee(facts, GripMode.ONE_HANDED), firstStrike)
        assertEquals(WeaponGrip.melee(facts, GripMode.TWO_HANDED), WeaponGrip.strike(second, actor, AttackUse.MELEE))
        assertEquals(firstStrike, WeaponGrip.strike(first, actor, AttackUse.MELEE))
        assertEquals(Hands(1), component.handsRequired)
        assertEquals(profileDice(1, 8), facts.damage)
        assertEquals(profileDice(1, 8), component.damage)
        assertEquals(Hands(1), first.get<EquippableComponent>()?.handsRequired)
    }

    @Test
    fun `missing versatile capability and invalid ownership or grip cannot select alternate damage`() {
        val ordinary = profileFacts(alternate = null)
        assertThrows(IllegalArgumentException::class.java) { WeaponGrip.melee(ordinary, GripMode.TWO_HANDED) }
        assertNull(WeaponGrip.strike(held(ordinary.component(), 2), actor, AttackUse.MELEE))
        val component = profileFacts().component().copy(properties = emptySet())
        assertFalse(WeaponGrip.versatile(component))
        assertNull(WeaponGrip.strike(held(component, 2), actor, AttackUse.MELEE))
        assertNull(WeaponGrip.strike(held(component, 1), ActorId("other"), AttackUse.MELEE))
        assertNull(WeaponGrip.strike(WorldEntity(EntityId("missing")), actor, AttackUse.MELEE))
        val emptyGrip = WorldEntity(EntityId("empty-grip"), components = listOf(EquippableComponent(EquipSlot.MAIN_HAND, Hands(1), actor)))
        assertNull(WeaponGrip.strike(emptyGrip, actor, AttackUse.MELEE))
        assertNull(WeaponGrip.strike(WorldEntity(EntityId("unequipped"), components = listOf(component)), actor, AttackUse.MELEE))
        assertNull(WeaponGrip.strike(held(profileFacts().component(), 2, slot = EquipSlot.OFF_HAND), actor, AttackUse.MELEE))
    }

    @Test
    fun `thrown attacks retain base dice and unsupported ranged use remains unavailable`() {
        val component = profileFacts().component().copy(properties = setOf(WeaponProperty.VERSATILE, WeaponProperty.THROWN))
        val item = held(component, 2)
        assertEquals(WeaponStrike(DamageType.SLASHING, profileDice(1, 8), null), WeaponGrip.strike(item, actor, AttackUse.THROWN))
        assertNull(WeaponGrip.strike(item, actor, AttackUse.RANGED))
        assertNull(WeaponGrip.strike(held(component.copy(properties = emptySet()), 1), actor, AttackUse.THROWN))
    }

    @Test
    fun `fixed damage remains diceless and two handed or ranged restrictions stay unchanged`() {
        val fixed = profileFacts(dice = null, alternate = null, fixed = 1)
        val expected = WeaponStrike(DamageType.SLASHING, null, 1)
        assertEquals(expected, WeaponGrip.melee(fixed, GripMode.ONE_HANDED))
        assertEquals(expected, WeaponGrip.strike(held(fixed.component(), 1), actor, AttackUse.MELEE))
        val two = fixed.component().copy(handsRequired = Hands(2), properties = setOf(WeaponProperty.TWO_HANDED))
        assertThrows(IllegalArgumentException::class.java) { WeaponGrip.melee(two, GripMode.ONE_HANDED) }
        assertNull(WeaponGrip.strike(held(two, 1), actor, AttackUse.MELEE))
        val ranged = fixed.component().copy(ranged = true)
        assertThrows(IllegalArgumentException::class.java) { WeaponGrip.melee(ranged, GripMode.ONE_HANDED) }
        assertEquals(expected, WeaponGrip.strike(held(ranged, 1), actor, AttackUse.RANGED))
        assertNull(WeaponGrip.strike(held(ranged, 1), actor, AttackUse.MELEE))
    }

    private fun held(weapon: WeaponComponent, hands: Int, id: String = "item", slot: EquipSlot = EquipSlot.MAIN_HAND) = WorldEntity(
        EntityId(id),
        components = listOf(weapon, EquippableComponent(slot, Hands(hands), actor)),
    )
}

private fun profileDice(count: Int, sides: Int) = DamageDice(DiceCount(count), DieSides(sides))

private fun profileFacts(
    type: DamageType = DamageType.SLASHING,
    dice: DamageDice? = profileDice(1, 8),
    alternate: DamageDice? = profileDice(1, 10),
    fixed: Int? = null,
) = WeaponFacts(
    if (alternate == null) emptySet() else setOf(WeaponProperty.VERSATILE),
    type, dice, fixed, WeaponMastery.SAP, false, null, null, alternate,
)

private fun WeaponFacts.component() = WeaponComponent(
    WeaponId("profile"),
    diceCount,
    diceSides,
    damageType,
    handsRequired,
    properties = properties,
    versatileDamage = versatileDamage,
    fixedDamage = fixedDamage,
)
