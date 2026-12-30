package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellSlots
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.AfterEach
import java.nio.file.Path

abstract class CombatFixture {
    val catalog = SqliteCatalogAdapter(Path.of(System.getProperty("aetherion.root"), "data/catalog-v2.sqlite"), expectedCatalogHash())
    val source = ActorId("first")
    val target = ActorId("second")
    val turn = TurnId("first-turn")
    val trigger = Trigger(source, target, turn)
    val self = Trigger(target, target, turn)
    val zero = Point3(0.0, 0.0, 0.0)
    val reaction = Resource(Pool.REACTION)
    val faces = ArrayDeque<Int>()
    val thrown = mutableListOf<Int>()
    val engine = CombatEngine(
        catalog,
        ReviewedBlueprints { key ->
            if (key == BlueprintId("gear:tinderbox")) Blueprint(key, emptyList()) else null
        },
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )
    val shot = Effect.AttackRoll(5, SightLine(Cover.NONE, false))
    val weapon = WeaponStrike(DamageType.PIERCING, DamageDice(DiceCount(1), DieSides(8)), null)
    val hit = Effect.DealDamage(weapon, 3, DamageBasis.ATTACK)
    fun damage(points: Int) = Effect.DealDamage(WeaponStrike(DamageType.FIRE, null, points))
    fun fighter(who: ActorId, hp: Int = 30, modifiers: List<Modifier> = emptyList()): Combatant {
        val slots = listOf(SpellSlots(SpellCircle(1), SlotCount(0), SlotCount(1)))
        val actor = ActorStateCodec.restore(who, HitPoints(hp), HitPoints(30), slots = slots)
        return CombatantFactory.assemble(
            actor,
            ArmorClass(15),
            zero,
            30.0,
            resources = mapOf(reaction to Counter(1, 1)),
            modifiers = modifiers.withIndex().associate { ModifierId("source:" + it.index) to it.value },
        )
    }

    fun initial(victim: Combatant = fighter(target), attacker: Combatant = fighter(source)) =
        CombatState(mapOf(source to attacker, target to victim))

    fun CombatState.step(op: Effect, context: Trigger = trigger) = engine.apply(this, context, op)
    val CombatState.victim get() = fighters.getValue(target)

    @AfterEach
    fun close() {
        catalog.close()
    }
}
