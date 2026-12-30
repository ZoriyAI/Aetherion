package ai.aetherion.server

import ai.aetherion.rules.Condition
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

internal class MapWalkTest {
    private val sample = Path.of(System.getProperty("aetherion.root"), "..", "ops", "pilot-2.0", "lan", "examples")
    private val original = readPhoneTable(Files.readString(sample.resolve("table.json")))
    private val start = original.passage.roster.first().cell
    private val blank = original.passage.copy(route = emptyList())
    private val goal = Cell(4, 0, 0)
    private fun link(key: String, from: Cell, to: Cell, difficult: Boolean = false) =
        WalkLink(key, from, RouteCell(to, difficult, emptyList()))

    @Test
    fun `map handoff retains simultaneous attack options from the selected border`() {
        val table = readPhoneTable(Files.readString(sample.resolve("map-table.json")))
        assertEquals(original.passage, table.passage)
        assertEquals(original.seats, table.seats)
    }

    @Test
    fun `more steps cost less on a clear path than a short hard crossing`() {
        val a = Cell(2, 0, 0)
        val b = Cell(3, 0, 0)
        val c = Cell(1, 1, 0)
        val d = Cell(2, 1, 0)
        val e = Cell(3, 1, 0)
        val hard = listOf(link("a", start, a, true), link("b", a, b, true), link("c", b, goal))
        val clear = listOf(link("d", start, c), link("e", c, d), link("f", d, e), link("g", e, goal))
        val map = WalkMap(goal, hard + clear)
        assertEquals(clear.map { it.step }, map.resolve(blank).route)
        val prone = blank.roster.first().copy(conditions = setOf(Condition.PRONE))
        val crawling = blank.copy(roster = listOf(prone))
        assertEquals(3, map.resolve(crawling).route.size)
    }

    @Test
    fun `same endpoints preserve edge cost and attacks even when input order changes`() {
        val gate = original.passage.route.single()
        val fast = WalkLink("fast", start, gate)
        val slow = link("slow", start, gate.cell, true)
        for (order in listOf(listOf(fast, slow), listOf(slow, fast))) {
            assertEquals(original.passage, WalkMap(gate.cell, order).resolve(blank))
        }
    }

    @Test
    fun `unreachable or ambiguous requests do not fabricate moves`() {
        val finish = original.passage.route.single().cell
        val wrong = WalkMap(finish, listOf(link("back", finish, start)))
        assertThrows(IllegalArgumentException::class.java) { wrong.resolve(blank) }
        assertThrows(IllegalArgumentException::class.java) { wrong.resolve(original.passage) }
        assertThrows(IllegalArgumentException::class.java) { wrong.resolve(blank.copy(kind = TravelKind.TELEPORT)) }
        assertThrows(IllegalArgumentException::class.java) { link("jump", start, goal) }
    }

    @Test
    fun `shortest path search agrees with exhaustive paths over weighted directed subgraphs`() {
        val arcs = listOf(0 to 1, 0 to 2, 1 to 2, 2 to 1, 1 to 3, 2 to 3)
        for (mask in 0..63) {
            val active = arcs.mapIndexedNotNull { n, (a, b) ->
                if ((1 shl n) and mask == 0) null else Arc("e$n", a, b, (n + 1) * (n % 2 + 1))
            }
            val graph = DirectedPaths((0..3).toSet(), active)
            val possible = listOf(listOf(0, 1, 3), listOf(0, 2, 3), listOf(0, 1, 2, 3), listOf(0, 2, 1, 3))
            val costs = possible.mapNotNull { path -> pathCost(path, active) }
            assertEquals(costs.minOrNull(), graph.best(0, 3) { d, cost -> d + cost.toBigDecimal() }?.sum())
            assertNull(graph.fewest(3, 0))
            assertEquals(emptyList<Int>(), graph.fewest(0, 0))
        }
    }

    private fun pathCost(path: List<Int>, edges: List<Arc<Int, Int>>): Int? {
        var cost = 0
        for ((a, b) in path.zipWithNext()) {
            cost += edges.singleOrNull { it.from == a && it.to == b }?.value ?: return null
        }
        return cost
    }
}
