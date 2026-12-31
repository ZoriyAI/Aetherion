package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertTrue

/** Shared isolated scene builders; no campaign store or live owner history is touched. */
internal object PublicQuoteSpanFixture {
    fun scene(locale: String = "RU", kind: String = "QUESTION"): ObjectNode = trialJson.createObjectNode().apply {
        putObject("group").apply {
            putObject("worldTerms").put("locale", locale)
            putArray("heroes").addObject().put("seat", "p2").put("character", "Рита")
        }
        putObject("current").put("kind", kind).put("words", "Какие заявки были по порядку?")
        putArray("publicChronology")
    }

    fun move(data: ObjectNode, position: Int, words: String, reply: String = "Мир ответил."): ObjectNode =
        data.withArray("publicChronology").addObject().apply {
            put("position", position)
            putObject("hero").put("seat", "p2").put("kind", "FREE").put("words", words)
            putObject("gm").put("kind", "SCENE").put("reply", reply)
        }

    fun spans(data: ObjectNode): List<String> {
        val offered = data.path("quoteSpans")
        assertTrue(offered.isMissingNode || offered.isArray)
        assertTrue(offered.all { it.isTextual })
        return offered.map { it.textValue() }
    }

    fun declarations(vararg words: String, english: Boolean = false): String =
        (if (english) "Hero declarations in order: " else "Заявки героев по порядку: ") +
            words.joinToString(" ") { "Рита — «$it»" }
}
