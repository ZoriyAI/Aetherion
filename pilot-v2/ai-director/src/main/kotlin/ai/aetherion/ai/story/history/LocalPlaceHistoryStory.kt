package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** Optional witness contracts; absent flags keep the earlier story request unchanged. */
internal object LocalPlaceHistoryStory {
    val PAST_FIELDS = listOf("pastWitness", "pastHours", "pastAccount")
    val RETURN_FIELDS = listOf("witness", "change", "opportunity")
    val NEWS_TOPICS = setOf("NEWS_OPENING", "NEWS_SECOND", "NEWS_THIRD", "NEWS_CLARIFY")

    fun isReturn(role: StoryRole, data: JsonNode) = role == StoryRole.ARCHITECT && data.path("placeReturn").asBoolean()

    fun hasPast(role: StoryRole, data: JsonNode) = role == StoryRole.ARCHITECT &&
        data.path("placeMemory").asBoolean() &&
        (data.path("sceneResidents").asBoolean() || data.path("localPassage").asBoolean()) &&
        !isReturn(role, data)

    fun fieldSchema(role: StoryRole, field: String, data: JsonNode): Map<String, Any>? {
        if (isReturn(role, data)) return returnSchema(field, data)
        if (!hasPast(role, data)) return null
        return when (field) {
            "pastWitness" -> mapOf("type" to "string", "enum" to pastWitnesses(data))
            "pastHours" -> mapOf("type" to "string", "enum" to ((1..72).map(Int::toString) + ""))
            "pastAccount" -> witnessText(data)
            else -> null
        }
    }

    // Witness codes use Latin letters even when the narrative must be written in Cyrillic.
    private fun witnessText(data: JsonNode): Map<String, Any> {
        val field = mapOf("type" to "string", "maxLength" to 220)
        val alphabet = LocalSceneLanguage.alphabet(data.at("/worldTerms/locale").asText()) ?: return field
        return field + ("pattern" to "^([$alphabet«“0-9][$alphabet 0-9.,!?«»“”’'():…–—-]{0,219})?$")
    }

    // On a failed address, only the primary resident is guaranteed to exist in the next proposal.
    private fun pastWitnesses(data: JsonNode) = if (data.path("validationError").asText() == "PAST_WITNESS") {
        listOf("OPENING", "")
    } else {
        listOf("OPENING", "SECOND", "THIRD", "")
    }

    private fun returnSchema(field: String, data: JsonNode) = when (field) {
        "witness" -> mapOf("type" to "string", "enum" to (data.path("returnResidents").fieldNames().asSequence().toList() + "NONE"))
        "change" -> mapOf("type" to "string", "maxLength" to 220)
        "opportunity" -> mapOf("type" to "string", "maxLength" to 160)
        else -> null
    }

    fun task(role: StoryRole, data: JsonNode, task: String): String = when {
        isReturn(role, data) -> RETURN_TASK
        hasPast(role, data) -> task + PAST_TASK
        role == StoryRole.GM && data.path("current").path("kind").asText() == "QUESTION" && data.has("newsTopics") -> task + NEWS_TASK
        else -> task
    }

    private val PAST_TASK = """

        placeMemory=true: дай недавнюю местную перемену, о которой может лично рассказать один житель.
        Код свидетеля pastWitness пиши латиницей дословно "OPENING" для person. Это код, а не имя человека.
        Только при непустых secondPerson или thirdPerson разрешены соответственно "SECOND" или "THIRD".
        При validationError=PAST_WITNESS используй только "OPENING" для рассказа person.
        pastWitness — OPENING, SECOND или THIRD; pastHours — целое число часов от 1 до 72 в строке,
        прошедших до появления места; pastAccount — его доступное личное свидетельство до 220 символов,
        напиши одно короткое законченное предложение из 8–16 слов.
        При INVALID_TEXT:pastAccount сократи свидетельство до одной фразы без пояснений.
        Если указаны свидетель и время, начни текст с буквы и заполни его обязательно.
        Пиши свидетельство на языке worldTerms.locale. Код свидетеля в текст не вставляй.
        При MIXED_WORD заново сформулируй фразу без смешения алфавитов внутри слова.
        Это история места до прихода героев, без их действий и без чужих тайн, наград, цен или новых маршрутов.
        Не дублируй opening и другие поля. При REPEATED_PAST опиши другое наблюдение этого жителя.
        Не заменяй свидетельство заглушкой. Только если свидетельства нет, все три поля — пустые строки.
        Частично пустая тройка недопустима. При editingDraft сохрани совместимую историю;
        при validationError перепроверь весь черновик, включая личность и все три поля.
    """.trimIndent()
    private val RETURN_TASK = """
        Ты ИИ-Архитектор. placeReturn=true: группа возвращается в знакомое place.
        opening — исходная открытая сцена, elapsedMinutes — прошедшие игровые минуты,
        priorChange — уже наблюдённая перемена. returnResidents содержит доступных жителей:
        ключ — стабильная местная личность, person — точное имя, need — его известная потребность.
        Дай одну новую видимую местную перемену за это время по потребности конкретного жителя.
        witness — только точный ключ returnResidents; change — публичное действие этого жителя до 220 символов,
        opportunity — новая добровольная возможность до 160 символов. Эти два поля могут быть длиннее 100 символов.
        Свяжи возможность с переменой и конкретным действием в мире. Избегай общих отзывов и оценок.
        Не повторяй priorChange. Не сочиняй личные показания, тайны, ресурсы, цену, новый маршрут,
        расход хода, решение или действия героя, обязательное дело и закрытие темы.
        Если подтверждённой перемены нет, верни witness=NONE, change и opportunity — пустые строки.
        Иначе оба текста непусты. Не добавляй других полей и не возвращай черновик нового места.
    """.trimIndent()
    private val NEWS_TASK = """

        Вопрос о том, что герой замечает сейчас, — ANSWER по открытой сцене. Если сведений нет, уточни вопрос.
        Для QUESTION newsTopics содержит только доступных адресатов: NEWS_OPENING, NEWS_SECOND, NEWS_THIRD.
        Значения — точные имена жителей. Вопрос о местных новостях, недавней истории или последних трёх днях
        направь названному в current.words жителю, выбрав его точный предложенный ключ без замены имени.
        Не выбирай другого адресата. При неоднозначности выбери NEWS_CLARIFY только если он предложен;
        иначе ANSWER с одним уточнением. NEWS_CLARIFY не служит обычным ответом на ясный вопрос.
        При выборе NEWS_* reply и development пусты: Kotlin выберет личное свидетельство этого жителя
        в этом месте за последние 4320 минут (три игровых дня), включая отсутствие свидетельства.
        Не сочиняй новость, личное знание или развитие по recalled. Сохрани темы помощи и покупок для таких вопросов.
    """.trimIndent()
}
