package ai.aetherion.rules

/**
 * Exhaustive counterexample to a prototype that converts semantic scores to a DC and advantage.
 * Uses the packaged rules and the same deterministic fighter fixture as InfluenceTest.
 * No model, no campaign content, no sampled or paid requests.
 */
fun main() {
    val fixture = InfluenceFixture
    val initial = fixture.state()
    val counts = linkedMapOf<Attitude, Int>()
    var prototype = 0
    // The high semantic score in the prototype lowers DC to 11 and grants advantage.
    // This is the comparison subject only. No semantic score enters Influence.resolve.
    for (a in 1..20) {
        for (b in 1..20) {
            if (maxOf(a, b) >= 11) prototype++
            for (attitude in Attitude.entries) {
                val influence = fixture.influence(attitude = attitude, intelligence = 18)
                val result = fixture.resolve(initial, influence, a, b)
                val test = requireNotNull(result.test)
                val face = when (attitude) {
                    Attitude.INDIFFERENT -> a
                    Attitude.FRIENDLY -> maxOf(a, b)
                    Attitude.HOSTILE -> minOf(a, b)
                }
                check(test.natural == face && test.total == face + 6 && test.targetNumber == 18)
                check(test.success == (face + 6 >= 18) && fixture.action(result) == 0)
                counts[attitude] = counts.getOrDefault(attitude, 0) + if (test.success) 1 else 0
            }
        }
    }
    check(prototype == 300)
    check(counts == mapOf(Attitude.FRIENDLY to 279, Attitude.INDIFFERENT to 180, Attitude.HOSTILE to 81))
    for (disposition in listOf(Reception.WILLING, Reception.UNWILLING)) {
        val result = fixture.resolve(initial, fixture.influence().copy(reception = disposition))
        check(result.test == null && fixture.action(result) == 0)
    }
    check(fixture.action(initial) == 1)
    println("All 400 ordered d20 pairs, INT 18, CHA check +6. Prototype $prototype/400. Kotlin $counts. Two no-roll cases passed.")
}
