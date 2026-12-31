package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * Defence at the actual model role boundary: a resumed private answer is only GM QUESTION data.
 * The server owns seat/revision eligibility and bounds the original Narration.reply. No role name
 * inside JSON grants access. Strip the complete quote and flag before settings, guidance and HTTP
 * composition for every other role or move; never copy a sibling field such as player words.
 * priorSeatReply is always stripped: private retrieval belongs to Kotlin, never the model context.
 */
internal fun resumeAnswerContext(role: StoryRole, data: JsonNode): JsonNode {
    if (data !is ObjectNode) return data
    if (!data.has("priorAnswerBeforeBreak") && !data.has("answeredBeforeBreak") && !data.has("priorSeatReply")) return data
    val filtered = data.deepCopy()
    if (!resumeAnswerAllowed(role, data)) {
        filtered.remove(listOf("answeredBeforeBreak", "priorAnswerBeforeBreak"))
    } else if (!resumeQuoteValid(data.path("priorAnswerBeforeBreak"))) {
        filtered.remove("priorAnswerBeforeBreak")
    }
    filtered.remove("priorSeatReply")
    return filtered
}

/** The actual request role grants access; labels inside data never participate. */
private fun resumeAnswerAllowed(role: StoryRole, data: JsonNode) = role == StoryRole.GM &&
    data.at("/current/kind").asText() == "QUESTION" &&
    data.path("answeredBeforeBreak").isBoolean &&
    data.path("answeredBeforeBreak").booleanValue()

/** Accept exactly the server's reply-only projection and discard an enlarged object in full. */
private fun resumeQuoteValid(quote: JsonNode) = quote.isObject &&
    quote.fieldNames().asSequence().toSet() == setOf("reply") &&
    quote.path("reply").isTextual &&
    quote.path("reply").textValue().isNotBlank()

/** Restrict personal perspective and retrieval instructions to the actual GM question role. */
private fun personalQuestionAllowed(role: StoryRole, data: JsonNode) = role == StoryRole.GM &&
    data.at("/current/kind").asText() == "QUESTION"

/** Personal perspective contains no quote, revision or inferred private conversation. */
internal fun priorSeatReplyGuide(role: StoryRole, data: JsonNode): String {
    if (!personalQuestionAllowed(role, data) || !data.path("personalQuestionView").asBoolean(false)) return ""
    return "\nОтвечай с позиции героя. Недостаток сведений не доказывает, что разговора не было. " +
        "Если ответ неизвестен, скажи, что герой этого пока не знает. Не делай выводов о чужих беседах. " +
        "Отсутствие событий не означает откат или потерю разговора. " +
        "Говори естественно, без ссылок на журнал, историю, записи и внутренние данные. " +
        "Если герой просит собеседника что-то предложить, дай ему высказаться сейчас. " +
        "При воспоминании отделяй доступные герою сведения от чужих частных разговоров.\n"
}

/** The plain scene handler can retrieve one private quote without model reconstruction. */
internal fun offersPersonalRecall(data: JsonNode) = data.path("offerPersonalRecall").asBoolean(false) &&
    data.path("personalQuestionView").asBoolean(false) &&
    !data.path("answerOnly").asBoolean(false) &&
    !data.path("quoteOnly").asBoolean(false) &&
    !data.has("articleKeys")

internal fun personalRecallGuide(role: StoryRole, data: JsonNode): String {
    if (!personalQuestionAllowed(role, data) || !offersPersonalRecall(data)) return ""
    val guidance = """
        |Главное правило выбора kind. Сначала определи, просит ли игрок ВСПОМНИТЬ сказанное ему раньше.
        |Личные ответы намеренно скрыты от тебя. Отсутствие текста разговора не говорит о его содержании.
        |Для просьбы повторить реплику, напомнить ранее предложенное имя, условие или совет верни ровно
        |{"kind":"MY_LAST_REPLY","reply":"","development":""}. Сервер найдёт дословный ответ сам.
        |Даже когда спрашивают заодно о согласии, не сочиняй ответ по пустой истории.
        |Для просьбы к собеседнику сказать что-то сейчас, даже при упоминании названия, сначала дай живой ответ.
        |Формат {"kind":"ANSWER","reply":"Слова собеседника","development":""}. Не повторяй этот образец дословно.
        |Для воспоминания о действиях героев, совершённых сделках или новостях используй их отдельные темы.
    """.trimMargin()
    return "\n$guidance"
}
