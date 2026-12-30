package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.Cover
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.Counter
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.relocated

internal abstract class CampaignCastingFixtureTest : CombatFixture() {
    val casting = CampaignCasting(catalog)
    val enemies = setOf(target)
    val clear = SightLine(Cover.NONE, false)
    val adjacent = ActorId("adjacent-enemy")

    fun caster(
        basis: ClassBasis,
        spell: CampaignSpell,
        held: HeldWeapon? = null,
        shield: Boolean = false,
        selected: Boolean = true,
    ): CharacterSheet = characterInput(basis).copy(
        armor = null,
        shield = shield,
        intelligence = 14,
        wisdom = 18,
        charisma = 16,
    ).build(
        TrialHero("p1", "Chosen caster", basis, "Any setting"),
        HeroArmorTable.load(catalog),
        held,
        spells = if (selected) setOf(spell) else emptySet(),
    )

    fun frame(sheet: CharacterSheet, recipient: Combatant = fighter(target), third: Combatant? = null): CampaignBattleFrame {
        val pools = listOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION).associate { Resource(it) to Counter(1, 1) }
        val hero = fighter(sheet.hero).tweaked(resources = pools)
        val units = listOfNotNull(hero, recipient, third).associateBy { it.actor.id }
        val paths = units.keys.flatMap { a -> units.keys.filter { it != a }.map { b -> (a to b) to clear } }.toMap()
        val state = CombatState(units, lines = paths)
        val order = TurnOrder(units.keys.mapIndexed { index, id -> InitiativeRoll(id, 20 - index, 20 - index) })
        return CampaignBattleFrame(state, order)
    }

    fun CampaignBattleFrame.withUnit(unit: Combatant) = copy(state = state.copy(fighters = state.fighters + (unit.actor.id to unit)))
    fun CampaignBattleFrame.withPool(sheet: CharacterSheet, pool: Pool, left: Int): CampaignBattleFrame {
        val unit = state.fighters.getValue(sheet.hero)
        val resource = Resource(pool)
        return withUnit(unit.tweaked(resources = unit.resources + (resource to Counter(left, 1))))
    }

    fun ActorState.withMagic(activeConcentrations: List<SpellId> = this.activeConcentrations, slots: List<SpellSlots> = this.slots) =
        ActorStateCodec.restore(id, hp, maxHp, tempHp, activeConcentrations, slots)

    fun atDistance(feet: Double) = fighter(target).relocated(point = Point3(feet, 0.0, 0.0))
}
