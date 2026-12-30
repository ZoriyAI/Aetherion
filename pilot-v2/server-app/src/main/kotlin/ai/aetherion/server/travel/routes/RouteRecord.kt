package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.Passage
import ai.aetherion.rules.PassageStep
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Travel

/** Internal, server-authored input for one passage. Never a client command or character save. */
@JvmRecord
internal data class Cell(val x: Int, val y: Int, val z: Int) {
    fun point() = Point3(x * 5.0, y * 5.0, z * 5.0)
}

@JvmRecord
internal data class Marcher(
    val key: String,
    val cell: Cell,
    val hp: Int,
    val maxHp: Int,
    val temporary: Int,
    val armor: Int,
    val remaining: Int,
    val hasReaction: Boolean,
    val conditions: Set<Condition>,
    val concentration: String?,
    val saveBonus: Int,
) {
    fun fighter(): Combatant {
        val spells = listOfNotNull(concentration?.let(::SpellId))
        val state = ActorStateCodec.restore(ActorId(key), HitPoints(hp), HitPoints(maxHp), HitPoints(temporary), spells)
        require(hp > 0 && Condition.EXHAUSTION !in conditions)
        require(conditions.none { it == Condition.CHARMED || it == Condition.GRAPPLED || it == Condition.FRIGHTENED })
        val pools = mapOf(Resource(Pool.REACTION) to Counter(if (hasReaction) 1 else 0, 1))
        val unit = CombatantFactory.assemble(
            state,
            ArmorClass(armor),
            cell.point(),
            remaining.toDouble(),
            conditions = conditions,
            resources = pools,
        )
        require(!unit.unableToAct || spells.isEmpty())
        return unit
    }
}

@JvmRecord
internal data class BoundaryAttack(
    val owner: String,
    val reach: Int,
    val cover: Cover,
    val obscured: Boolean,
    val detectsMover: Boolean,
    val detectedByMover: Boolean,
    val attackBonus: Int,
    val dice: Int,
    val sides: Int,
    val type: DamageType,
    val damageBonus: Int,
) {
    fun option(): MeleeOption {
        val path = SightLine(cover, obscured, detectsMover, detectedByMover)
        val strike = WeaponStrike(type, DamageDice(DiceCount(dice), DieSides(sides)), null)
        return MeleeOption(ActorId(owner), Feet(reach), path, attackBonus, strike, damageBonus)
    }
}

@JvmRecord
internal data class RouteCell(val cell: Cell, val difficult: Boolean, val attacks: List<BoundaryAttack>)

internal enum class TravelKind { WALK, REACTION, DISPLACEMENT, TELEPORT }

@JvmRecord
internal data class RouteRecord(
    val mover: String,
    val turn: String,
    val kind: TravelKind,
    val grantedFeet: Int?,
    val disengaged: Boolean,
    val roster: List<Marcher>,
    val route: List<RouteCell>,
) {
    fun state(): CombatState {
        val units = roster.map { it.fighter() }.associateBy { it.actor.id }
        require(units.size == roster.size)
        return CombatState(units, metric = DistanceMetric.TACTICAL_GRID_5FT)
    }

    fun order(): Passage {
        val travel = when (kind) {
            TravelKind.WALK -> Travel.Walk.also { require(grantedFeet == null) }
            TravelKind.TELEPORT -> Travel.Teleport.also { require(grantedFeet == null) }
            TravelKind.REACTION -> Travel.UsingReaction(Feet(requireNotNull(grantedFeet)))
            TravelKind.DISPLACEMENT -> Travel.Displacement(Feet(requireNotNull(grantedFeet)))
        }
        val legs = route.map { PassageStep(it.cell.point(), it.difficult, it.attacks.map(BoundaryAttack::option)) }
        return Passage(ActorId(mover), TurnId(turn), travel, legs, disengaged)
    }
}

@JvmRecord
internal data class ThrownFace(val sides: Int, val result: Int)

internal enum class RouteChoice { ACCEPT, DECLINE, CONCENTRATION_SAVE }

@JvmRecord
internal data class RouteDecision(val owner: String, val choice: RouteChoice, val rolls: List<ThrownFace>)

@JvmRecord
internal data class RouteJournal(val route: RouteRecord, val decisions: List<RouteDecision>)
