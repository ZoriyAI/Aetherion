package ai.aetherion.ai

import ai.aetherion.domain.PublicQuoteKey
import ai.aetherion.domain.PublicQuoteSpanKey
import com.fasterxml.jackson.databind.JsonNode

/** The server owns chronology membership; the adapter admits only offered canonical endpoints. */
internal fun offeredQuoteSpans(data: JsonNode): List<String> {
    if (data.at("/current/kind").asText() != "QUESTION" ||
        !data.path("quoteKeys").isArray ||
        data.path("answerOnly").asBoolean() ||
        data.has("articleKeys") ||
        !data.path("quoteSpans").isArray
    ) {
        return emptyList()
    }
    val quotes = data.path("quoteKeys").mapNotNull { PublicQuoteKey.parse(it.asText()) }.map { it.encode() }.toSet()
    return data.path("quoteSpans").mapNotNull { PublicQuoteSpanKey.parse(it.asText()) }
        .filter { "WORDS_${it.first}" in quotes && "WORDS_${it.last}" in quotes }
        .map { it.encode() }.distinct().take(PublicQuoteSpanKey.MAX_OPTIONS)
}

internal const val SPAN_QUOTE =
    " Если вопрос о действиях героев за несколько ходов, количестве предметов, взаимном расположении или противоречии " +
        "полностью покрывает предложенный quoteSpans, выбери этот ключ SPAN в kind. " +
        "Это точная упорядоченная группа заявок героев из 2–4 последовательных строк publicChronology в хронологическом порядке. " +
        "В SPAN_first_last first и last — индексы wordsKey первой и последней строки, не position и не номера ревизий. " +
        "Порядок определяет publicChronology, а не величина индексов. Бери только готовый ключ из quoteSpans, не создавай диапазон. " +
        "Оставь reply и development пустыми: стол дословно покажет все заявки группы в исходном порядке. " +
        "Заявка показывает намерение, а не подтверждённый исход; даже при gm заданном не подменяй слова героя результатом. " +
        "Не пересказывай творчески, не исправляй количества и взаимное расположение. " +
        "Не подгоняй другую тему под диапазон. Если группа не отвечает на весь вопрос, выбери ANSWER и раздели намерение и исход."

/** Only offered pairs of a public declaration and a later report are eligible. */
internal fun offeredObservations(data: JsonNode): List<String> {
    if (!data.path("observations").isArray || data.path("quoteOnly").asBoolean()) return emptyList()
    if (data.at("/current/kind").asText() != "QUESTION" || data.has("articleKeys") || data.path("answerOnly").asBoolean()) {
        return emptyList()
    }
    val keys = data.path("quoteKeys").map { it.asText() }.toSet()
    return data.path("observations").mapNotNull { PublicQuoteSpanKey.parseObservation(it.asText()) }
        .filter { "WORDS_${it.first}" in keys && "REPLY_${it.last}" in keys }
        .map { it.observation() }.distinct().take(PublicQuoteSpanKey.MAX_OPTIONS)
}
