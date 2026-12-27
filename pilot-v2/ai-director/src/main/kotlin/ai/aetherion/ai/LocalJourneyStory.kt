package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** Optional local-journey prompt contract; legacy roles keep their existing instructions. */
internal object LocalJourneyStory {
    fun instruction(role: StoryRole, fields: List<String>, data: JsonNode): String {
        val task = when (role) {
            StoryRole.ARCHITECT -> if (data.path("localPassage").asBoolean()) PASSAGE_TASK else role.task
            StoryRole.ACTIVITY -> if (hasJourney(data)) role.task + JOURNEY_TASK else role.task
            StoryRole.GM -> if (hasMemoryTopics(data)) role.task + MEMORY_TASK else role.task
            else -> role.task
        }
        return role.instruction(fields, LocalWorkStory.task(role, data, LocalPlaceHistoryStory.task(role, data, task)))
    }

    private fun hasJourney(data: JsonNode) = data.has("paths") ||
        data.has("beneficiaries") ||
        data.path("activities").any { it.asText() in JOURNEY_ACTIVITIES }

    private fun hasMemoryTopics(data: JsonNode) = data.path("current").path("kind").asText() == "QUESTION" && data.has("memoryTopics")

    fun architectChoices(field: String, data: JsonNode): List<String>? =
        if (field == "feet" && data.path("localPassage").asBoolean()) PASSAGE_FEET else null

    val PASSAGE_FIELDS = listOf("place", "person", "need", "opening", "secondPerson", "secondNeed", "thirdPerson", "thirdNeed", "feet")
    val PASSAGE_FEET = (300..3000 step 300).map(Int::toString)
    val JOURNEY_ACTIVITIES = setOf("WALK", "RETURN", "AID_OPENING", "AID_SECOND", "AID_THIRD")
    val MEMORY_TOPICS = setOf("MY_AID", "MY_AID_AND_PURCHASES", "ASK_OPENING", "ASK_SECOND", "ASK_THIRD")
    val PASSAGE_TASK = """
        Ты ИИ-Архитектор. Предложи новое соседнее населённое место для добровольной общей прогулки.
        premise — замысел мира, from — название исходного места, current — намерение героя.
        knownPlaces — известные названия, formerResidents — прежние жители: не повторяй их.
        Дорога безопасна и проходима. feet — строка 300–3000 с шагом 300.
        place — новое место, person и need — местный житель и его цель, opening — открытая сцена.
        secondPerson/secondNeed и thirdPerson/thirdNeed — разные необязательные жители и их цели;
        для отсутствующего жителя оба поля пусты. Все присутствующие названы в opening.
        Не назначай путь, слова и согласие за героев, обязательные дела, награды или цены.
        Это черновик до согласия всей группы. Если есть validationError, исправь ошибку во всём новом объекте.
    """.trimIndent()
    val JOURNEY_TASK = """

        WALK — явная добровольная общая прогулка к новому соседнему месту по безопасной проходимой дороге.
        RETURN — переход к известному соседнему месту: в reply скопируй точный ключ из paths
        вида place:opening либо place:<32hex>; значение — название. Не дописывай имя к ключу. Неясный путь — ASK.
        Дальняя поездка, разделение группы, препятствие, риск или скрытность требуют ASK, не WALK/RETURN.
        AID_OPENING/AID_SECOND/AID_THIRD — явно заявленная простая бытовая помощь без риска.
        Выбирай получателя только из beneficiaries: person — имя, need — его цель; учитывай именно current.
        Если адресат не назван и не единственный однозначный, задай ASK. Не выбирай его за героя.
        Help в бою, магия, риск, принуждение, условие и одно предложение услуг не AID. Никаких обязательных наград.
        Для WALK и AID_* reply — пустая строка. Для RETURN reply — только ключ paths, без рассказа.
    """.trimIndent()
    val MEMORY_TASK = """

        Для QUESTION memoryTopics содержит допустимые темы и их подписи: MY_AID — своя помощь,
        MY_AID_AND_PURCHASES — помощь и покупки вместе, ASK_OPENING/ASK_SECOND/ASK_THIRD —
        помнит ли указанный текущий житель оказанную ему помощь. Выбирай только переданный точный ключ.
        Если спрашивают о помощи и покупке вместе, выбери MY_AID_AND_PURCHASES, а не тему одной покупки.
        При выборе темы reply и development пусты: свидетельства и ответ выбирает сервер.
        Если адресат неоднозначен, верни ANSWER с одним уточнением, development пуст.
        Не выбирай жителя за героя, не выводи личное знание из соседства или recalled.
    """.trimIndent()
}
