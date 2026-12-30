package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** Original design questions prepared offline. No generator runtime, campaign database or dice access. */
internal object ArchitectIdeas {
    enum class Focus(val question: String) {
        LIVELIHOOD("От чьего труда зависит привычное занятие и чем можно помочь?"),
        MOVEMENT("Кто зависит от доступа к месту и как можно обойти препятствие?"),
        RELATIONS("Кому выгодно сотрудничество и почему другой житель сомневается?"),
        SUPPLY("Какой местный ресурс нужен разным людям и чем его можно заменить?"),
    }

    private enum class Pressure(val question: String) {
        TIMING("Что изменится, если никто не успеет вовремя?"),
        SHORTAGE("Чего может не хватать и кому это важно?"),
        DEPENDENCY("Чьё решение влияет на остальных?"),
        COMPETING_NEEDS("Какие интересы могут разойтись без злого умысла?"),
    }

    private enum class Clue(val question: String) {
        TRACE("Какой след можно заметить, не зная причины?"),
        REQUEST("К кому обратился бы за помощью сам житель?"),
        ROUTINE("Как это отразится на привычных делах?"),
        DISAGREEMENT("Почему два очевидца могут по-разному понять одно и то же?"),
    }

    private data class Angle(val focus: Focus, val pressure: Pressure, val clue: Clue)

    private val angles by lazy {
        requireNotNull(javaClass.getResourceAsStream("/knowledge/architect-ideas-v1.txt")).bufferedReader().useLines { lines ->
            lines.map { line ->
                val fields = line.split('/')
                require(fields.size == 3)
                Angle(Focus.valueOf(fields[0]), Pressure.valueOf(fields[1]), Clue.valueOf(fields[2]))
            }.toList().also {
                require(it.size == Focus.entries.size * Pressure.entries.size * Clue.entries.size && it.toSet().size == it.size)
            }
        }
    }

    fun suggest(focus: Focus, scenery: String): JsonNode {
        val pool = angles.filter { it.focus == focus }
        val offset = ArchitectReferencesScene.rank(scenery, focus.name).take(4).toInt(16) % pool.size
        val ranked = pool.drop(offset) + pool.take(offset)
        val first = ranked.first()
        val other = ranked.first { it.pressure != first.pressure && it.clue != first.clue }
        val alternatives = listOf(first, other).map { listOf(it.pressure.question, it.clue.question) }
        return trialJson.valueToTree(
            mapOf("kind" to "OPTIONAL_QUESTIONS", "focus" to focus.question, "alternatives" to alternatives),
        )
    }
}
