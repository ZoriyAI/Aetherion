package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class RealWeaponProjectionTest {
    @Test
    fun `blowgun preserves fixed one damage instead of inventing a die`() = withRealCatalog { source, catalog ->
        val record = source.projected(catalog).getValue(BlueprintId("weapon:blowgun"))
        val facts = requireNotNull(record.facts.equipment?.weapon)
        assertEquals(1, facts.fixedDamage)
        assertNull(facts.damage)
        assertNull(facts.diceCount)
        assertNull(facts.diceSides)
        assertEquals(DamageType.PIERCING, facts.damageType)
        assertEquals(WeaponMastery.VEX, facts.mastery)
        assertEquals(setOf(WeaponProperty.AMMUNITION, WeaponProperty.LOADING), facts.properties)
        assertEquals(1, facts.handsRequired.value)
        assertEquals(25, facts.normalRange?.value)
        assertEquals(100, facts.longRange?.value)
    }
}
