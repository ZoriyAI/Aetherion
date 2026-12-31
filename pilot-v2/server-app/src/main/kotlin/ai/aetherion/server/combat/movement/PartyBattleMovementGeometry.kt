package ai.aetherion.server

import ai.aetherion.domain.Point3
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sign

/** Pick one deterministic unoccupied square, routing around participants when the direct step is blocked. */
internal object PartyBattleMovementGeometry {
    fun step(from: Point3, target: Point3, occupied: Set<Point3>, approach: Boolean, allowed: (Point3, Point3) -> Boolean): Point3? {
        val before = distance(from, target)
        val direct = neighbors(from, target, approach).filter { it !in occupied && allowed(from, it) }
        direct.firstOrNull { improves(distance(it, target), before, approach) }?.let { return it }
        return Detour(from, target, occupied, approach, allowed).firstStep(direct)
    }

    /** Finite participant blockers require at most one extra ring around their count. */
    private class Detour(
        private val from: Point3,
        private val target: Point3,
        private val occupied: Set<Point3>,
        private val approach: Boolean,
        private val allowed: (Point3, Point3) -> Boolean,
    ) {
        private val radius = (occupied.size + 1) * 5.0
        private val visited = mutableSetOf(from)
        private val queue = ArrayDeque<Pair<Point3, Point3>>()

        fun firstStep(direct: List<Point3>): Point3? {
            direct.forEach { point ->
                queue.addLast(point to point)
                visited.add(point)
            }
            while (queue.isNotEmpty()) {
                val (point, first) = queue.removeFirst()
                if (expand(point, first)) return first
            }
            return null
        }

        private fun expand(point: Point3, first: Point3): Boolean {
            for (next in neighbors(point, target, approach)) {
                if (!admit(point, next)) continue
                if (improves(distance(next, target), distance(from, target), approach)) return true
                queue.addLast(next to first)
            }
            return false
        }

        private fun admit(previous: Point3, point: Point3): Boolean {
            if (abs(point.x - from.x) > radius || abs(point.y - from.y) > radius) return false
            return point !in occupied && allowed(previous, point) && visited.add(point)
        }
    }

    private fun neighbors(from: Point3, target: Point3, approach: Boolean): List<Point3> {
        val direction = if (approach) 1 else -1
        val ideal = from.copy(
            x = from.x + direction * sign(target.x - from.x) * 5.0,
            y = from.y + direction * sign(target.y - from.y) * 5.0,
        )
        return buildList {
            for (dx in -1..1) {
                for (dy in -1..1) {
                    if (dx != 0 || dy != 0) add(from.copy(x = from.x + dx * 5.0, y = from.y + dy * 5.0))
                }
            }
        }.sortedWith(
            compareBy<Point3> { direction * distance(it, target) }
                .thenBy { square(it.x - ideal.x) + square(it.y - ideal.y) }
                .thenBy { it.x }.thenBy { it.y },
        )
    }

    private fun improves(after: Double, before: Double, approach: Boolean) = if (approach) after < before else after > before
    private fun distance(a: Point3, b: Point3) = max(abs(a.x - b.x), abs(a.y - b.y))
    private fun square(value: Double) = value * value
}
