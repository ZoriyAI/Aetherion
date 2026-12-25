package ai.aetherion.server

import java.math.BigDecimal
import java.math.BigDecimal.ZERO
import java.util.PriorityQueue

/** Adjacency is indexed once. Stable edge keys resolve equal choices independently of input order. */
internal data class Arc<N, E>(val key: String, val from: N, val to: N, val value: E)

private data class Candidate<N>(val node: N, val cost: BigDecimal, val bound: BigDecimal, val sequence: Int)

internal class DirectedPaths<N : Any, E>(nodes: Set<N>, edges: List<Arc<N, E>>) {
    private val vertices = nodes.toSet()
    private val outgoing = edges.sortedBy { it.key }.groupBy { it.from }

    init {
        require(edges.size <= 4096 && vertices.size <= 2048)
        require(edges.map { it.key }.distinct().size == edges.size)
        require(edges.all { it.key.isNotBlank() && it.from in vertices && it.to in vertices && it.from != it.to })
    }

    private fun requireEndpoints(start: N, goal: N) = require(start in vertices && goal in vertices)

    private fun improves(known: BigDecimal?, next: BigDecimal) = known == null || next < known

    fun fewest(start: N, goal: N): List<E>? {
        requireEndpoints(start, goal)
        val queue = ArrayDeque<N>()
        val visited = mutableSetOf(start)
        val previous = mutableMapOf<N, Arc<N, E>>()
        queue.add(start)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node == goal) return trace(start, goal, previous)
            for (edge in outgoing[node].orEmpty().filter { visited.add(it.to) }) {
                previous[edge.to] = edge
                queue.add(edge.to)
            }
        }
        return null
    }

    /** Label extension must preserve order and never reduce cost. With a zero bound this is Dijkstra. */
    fun best(start: N, goal: N, lowerBound: (N) -> BigDecimal = { ZERO }, extend: (BigDecimal, E) -> BigDecimal): List<E>? {
        requireEndpoints(start, goal)
        val queue = PriorityQueue(compareBy<Candidate<N>> { it.bound }.thenBy { it.sequence })
        val previous = mutableMapOf<N, Arc<N, E>>()
        val distance = mutableMapOf(start to ZERO)
        var sequence = 0
        queue.add(Candidate(start, ZERO, ZERO, sequence++))
        fun explore(current: Candidate<N>) {
            for (edge in outgoing[current.node].orEmpty()) {
                val next = extend(current.cost, edge.value)
                require(next >= current.cost)
                if (!improves(distance[edge.to], next)) continue
                distance[edge.to] = next
                previous[edge.to] = edge
                queue.add(Candidate(edge.to, next, next + lowerBound(edge.to), sequence++))
            }
        }
        while (queue.isNotEmpty()) {
            val current = queue.remove()
            if (current.cost != distance[current.node]) continue
            if (current.node == goal) return trace(start, goal, previous)
            explore(current)
        }
        return null
    }

    private fun trace(start: N, goal: N, previous: Map<N, Arc<N, E>>): List<E> {
        val path = ArrayDeque<E>()
        var node = goal
        while (node != start) {
            val link = previous.getValue(node)
            path.addFirst(link.value)
            node = link.from
        }
        return path.toList()
    }
}
