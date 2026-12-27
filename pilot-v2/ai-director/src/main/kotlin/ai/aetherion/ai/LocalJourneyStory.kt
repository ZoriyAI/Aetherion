package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** Optional local-journey prompt contract; legacy roles keep their existing instructions. */
internal object LocalJourneyStory {
    fun instruction(role: StoryRole, fields: List<String>, data: JsonNode): String {
        val task = when (role) {
            StoryRole.ARCHITECT -> if (data.path("localPassage").asBoolean()) PASSAGE_TASK else role.task
            StoryRole.ACTIVITY -> activityTask(data)
            StoryRole.GM -> narrationTask(data)
            else -> role.task
        }
        return role.instruction(fields, LocalWorkStory.task(role, data, LocalPlaceHistoryStory.task(role, data, task)))
    }

    private fun narrationTask(data: JsonNode): String = when {
        freeScene(StoryRole.GM, data) -> if (data.path("worldResponseOnly").asBoolean()) REPAIR + FREE else FREE
        hasMemoryTopics(data) -> StoryRole.GM.task + MEMORY_TASK
        else -> StoryRole.GM.task
    }

    fun freeScene(role: StoryRole, data: JsonNode): Boolean = role == StoryRole.GM &&
        data.path("current").path("kind").asText() == "FREE" &&
        data.path("current").path("words").asText().isNotBlank()

    private fun activityTask(data: JsonNode): String {
        val keys = data.path("activities").map { it.asText() }.toSet()
        return buildString {
            append(StoryRole.ACTIVITY.task)
            if (keys.any { it == "DUEL" || it.startsWith("DUEL_") }) appendLine(DUEL)
            if (keys.any { it.startsWith("BUY_") }) appendLine(PURCHASE)
            if ("WALK" in keys) appendLine(WALK)
            if ("RETURN" in keys) appendLine(RETURN)
            if (keys.any { it.startsWith("AID_") }) appendLine(AID)
            append(LocalServiceStory.hiringInstruction(keys))
        }
    }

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
        heroNames — занятые имена героев. Для жителей нужны другие имена, в том числе при RESIDENT_IS_HERO.
        В person, secondPerson, thirdPerson только короткое имя без пояснения. Для отсутствующего жителя оставь пару пустой.
        Дорога безопасна и проходима. feet — строка 300–3000 с шагом 300.
        place — новое место, person и need — местный житель и его цель, opening — открытая сцена.
        secondPerson/secondNeed и thirdPerson/thirdNeed — разные необязательные жители и их цели;
        для отсутствующего жителя оба поля пусты. Все присутствующие названы в opening.
        Не назначай путь, слова и согласие за героев, обязательные дела, награды или цены.
        Это черновик до согласия всей группы. Если есть validationError, исправь ошибку во всём новом объекте.
    """.trimIndent()
    private const val DUEL = "DUEL или DUEL_* — начать бой с person либо целью из targets. Защита, пощада и показ оружия не нападение."
    private const val PURCHASE = "BUY_* — купить оружие из vendors. В reply ключ items продавца. Нет товара или неясно у кого купить — ASK."
    private const val WALK = "WALK — общая прогулка в новое соседнее место. Риск, скрытность, дальний путь либо разделение — ASK."
    private const val RETURN = "RETURN — вернуться к известным соседям. В reply точный ключ paths. Риск или неясность — ASK."
    private val AID = """
        AID_* — герой прямо выполняет безопасную бытовую помощь для person из beneficiaries по need, без награды.
        Предложение и условие — NONE. Боевой Help, магия или риск не AID. Получатель неоднозначен — ASK.
    """.trimIndent()
    private const val REPAIR = "Опиши только ответ собеседника и видимое изменение мира. Не упоминай героев по имени. "
    private val FREE = """
        Ты ведущий. Ответь на единственную новую заявку current.words. Только SCENE меняет историю.
        Для мирного действия верни SCENE. Если игрок обращается к жителю, в reply дай его прямой ответ.
        На предложение назови причину согласия, возражение или условие именно по предложенному делу.
        При исследовании расскажи, что удалось заметить. В development покажи конкретное следствие или препятствие.
        Не заменяй ответ атмосферой, жестом, погодой, старой целью или эхом предыдущих событий.
        Действуют только жители и окружение. Оставь игрокам все слова, движения, мысли и решения их героев.
        Предложить вместе сделать дело ещё не значит выполнить его или получить согласие. Не меняй тему.
        Учитывай место, people и localChange. recent, recalled, consequences и continuity относятся к прошлому.
        Не повторяй старые события и отвергнутые предложения. lastDecisions у каждого свои.
        Знания жителей ограничены свидетелями. Не придумывай связи и ресурсы. Учитывай новый факт прежде старого.
        Для риска, боя, проверки, смены места или ресурсов верни RULE без исхода. Если не хватает выбора, ASK.
        Для RULE и ASK в reply одна фраза, development пуст. Не повторяй заявку.
        Ответь на current.words без вступления. Для SCENE обязательно заполни обе строки, reply и development.
        В development напиши одно непустое предложение о результате для мира.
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
