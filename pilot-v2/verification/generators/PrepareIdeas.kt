// Offline preparation only. Compile with AlmasB/grammy at 469c221552b3421f03baa121dbbd71c7530c6d45.
// Input terms are our own. Neither external prose nor generator code is packaged in the game.
import com.almasb.grammy.Grammar
import java.util.Random

fun main() {
    val grammar = Grammar(Random(20261227L))
    grammar.addSymbol("origin", listOf("{focus}/{pressure}/{clue}"))
    grammar.addSymbol("focus", listOf("LIVELIHOOD", "MOVEMENT", "RELATIONS", "SUPPLY"))
    grammar.addSymbol("pressure", listOf("TIMING", "SHORTAGE", "DEPENDENCY", "COMPETING_NEEDS"))
    grammar.addSymbol("clue", listOf("TRACE", "REQUEST", "ROUTINE", "DISAGREEMENT"))
    val codes = List(2048) { grammar.flatten() }.distinct()
    check(codes.size == 64)
    codes.forEach(::println)
}
