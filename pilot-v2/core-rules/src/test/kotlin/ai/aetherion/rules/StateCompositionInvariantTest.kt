package ai.aetherion.rules

import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Hands
import ai.aetherion.domain.RuleRejection
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WorldEntity
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class StateCompositionInvariantTest {
    private val fixture = StateInvariantFixtures
    private val checker = StateInvariantChecker()

    @Test
    fun `same equipment slot cannot be occupied twice even within hand limit`() {
        rejects(
            listOf(
                fixture.equipment("one", 1, equippedBy = fixture.actorId),
                fixture.equipment("two", 1, equippedBy = fixture.actorId),
            ),
        )
    }

    @Test
    fun `hand slot requires a hand and nonhand slot cannot consume one`() {
        rejects(listOf(fixture.equipment("sword", 0)))
        rejects(listOf(fixture.equipment("robe", 1, EquipSlot.BODY)))
    }

    @Test
    fun `weapon grip must match equipment hand requirement`() {
        val entity = WorldEntity(
            EntityId("weapon"),
            components = listOf(
                WeaponComponent(
                    WeaponId("greatsword"),
                    DiceCount(2),
                    DieSides(6),
                    DamageType.SLASHING,
                    Hands(2),
                ),
                EquippableComponent(EquipSlot.MAIN_HAND, Hands(1)),
            ),
        )
        rejects(listOf(entity))
    }

    @Test
    fun `one entity cannot belong to two containers`() {
        rejects(
            listOf(
                fixture.container("a", "child"),
                fixture.container("b", "child"),
                WorldEntity(EntityId("child")),
            ),
        )
    }

    @Test
    fun `contained entity cannot simultaneously be equipped`() {
        rejects(
            listOf(
                fixture.container("bag", "sword"),
                fixture.equipment("sword", 1, equippedBy = fixture.actorId),
            ),
        )
    }

    @Test
    fun `rejected transition cannot replace original state with equal contents`() {
        val actor = fixture.actor()
        val before = CampaignState(listOf(actor))
        val replacement = CampaignState(listOf(actor))
        val result = CommandResult.Rejected(replacement, RuleRejection.UNKNOWN_ENTITY)
        assertThrows(IllegalArgumentException::class.java) { checker.checkTransition(before, result) }
    }

    private fun rejects(entities: List<WorldEntity>) {
        val state = CampaignState(listOf(fixture.actor()), entities)
        assertThrows(IllegalArgumentException::class.java) { checker.check(state) }
    }
}
