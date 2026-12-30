package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.Charges
import ai.aetherion.domain.ConsumableComponent
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.Hands
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ItemUseId
import ai.aetherion.domain.MaterialId
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.PartId
import ai.aetherion.domain.Pounds
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.observer.ObserverProjection
import ai.aetherion.observer.ProjectionInput
import ai.aetherion.rules.AiRecipeValidator
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class AuditGuardrailAndEqualityTest {
    @Test
    fun `AI recipe guardrails bound charges capacity and reject multi-d1 weapons`() {
        val unbounded = AiRecipeValidator.validate(
            listOf(ConsumableComponent(ItemUseId("sip"), Charges(Int.MAX_VALUE))),
            isStaticTemplate = true,
        )
        assertFalse(unbounded.valid)
        assertTrue(AiRecipeValidator.Rejection.INVALID_CONSUMABLE in unbounded.errors)

        val valid = AiRecipeValidator.validate(
            listOf(ConsumableComponent(ItemUseId("sip"), Charges(10))),
            isStaticTemplate = true,
        )
        assertTrue(valid.valid)

        val multiD1 = AiRecipeValidator.validate(
            listOf(WeaponComponent(WeaponId("club"), DiceCount(2), DieSides(1), DamageType.BLUDGEONING, Hands(1))),
            isStaticTemplate = true,
        )
        assertFalse(multiD1.valid)
        assertTrue(AiRecipeValidator.Rejection.INVALID_WEAPON_DIE_SIDES in multiD1.errors)

        val hugeContainer = AiRecipeValidator.validate(
            listOf(ContainerComponent(Pounds(1e300))),
            isStaticTemplate = true,
        )
        assertFalse(hugeContainer.valid)
        assertTrue(AiRecipeValidator.Rejection.INVALID_CONTAINER in hugeContainer.errors)
    }

    @Test
    fun `domain and observer immutable snapshots support value equality`() {
        val w = WeaponComponent(WeaponId("club"), DiceCount(1), DieSides(4), DamageType.BLUDGEONING, Hands(1))
        val bp1 = Blueprint(BlueprintId("weapon:club"), listOf(w))
        val bp2 = Blueprint(BlueprintId("weapon:club"), listOf(w))
        val s1 =
            CampaignState(
                listOf(ActorStateCodec.restore(ActorId("hero"), HitPoints(10), HitPoints(10))),
                listOf(bp1.instantiate(EntityId("e-1"))),
            )
        val s2 =
            CampaignState(
                listOf(ActorStateCodec.restore(ActorId("hero"), HitPoints(10), HitPoints(10))),
                listOf(bp2.instantiate(EntityId("e-1"))),
            )
        assertEquals(bp1, bp2)
        assertEquals(s1, s2)
        assertEquals(s1.hashCode(), s2.hashCode())
        assertEquals(
            MaterialPartsComponent(mapOf(PartId("head") to MaterialId("iron"))),
            MaterialPartsComponent(mapOf(PartId("head") to MaterialId("iron"))),
        )
        assertEquals(ContainerComponent(Pounds(30.0)), ContainerComponent(Pounds(30.0)))
        assertEquals(
            AliasResolution.Ambiguous(listOf(BlueprintId("monster:goblin-boss"), BlueprintId("monster:goblin-warrior"))),
            AliasResolution.Ambiguous(listOf(BlueprintId("monster:goblin-boss"), BlueprintId("monster:goblin-warrior"))),
        )
        val input = ProjectionInput(1L, emptyList(), emptyList())
        assertEquals(ObserverProjection().project(input, ActorId("hero")), ObserverProjection().project(input, ActorId("hero")))
    }

    @Test
    fun `actor codec rejects zero maxHp before campaign admission`() {
        // Нулевой максимум хитов непредставим: кодек отвергает снимок при конструировании,
        // StateInvariantChecker остаётся вторым рубежом для инвариантов уровня состояния.
        assertThrows(IllegalArgumentException::class.java) {
            ActorStateCodec.restore(ActorId("hero"), HitPoints(0), HitPoints(0))
        }
    }
}
