package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** Optional local-journey prompt contract; legacy roles keep their existing instructions. */
internal object LocalJourneyStory {
    fun instruction(role: StoryRole, fields: List<String>, data: JsonNode): String {
        val task = when (role) {
            StoryRole.ARCHITECT -> if (data.path("localPassage").asBoolean()) PASSAGE_TASK else role.task
            StoryRole.ACTIVITY -> activityTask(data)
            StoryRole.GM -> narrationTask(data) + chronology(data)
            else -> role.task
        }
        val focused = task + clarificationGuide(role, data)
        return role.instruction(fields, LocalWorkStory.task(role, data, LocalPlaceHistoryStory.task(role, data, focused)))
    }

    private fun narrationTask(data: JsonNode): String = when {
        freeScene(StoryRole.GM, data) -> if (data.path("worldResponseOnly").asBoolean()) REPAIR + FREE else FREE
        hasMemoryTopics(data) -> StoryRole.GM.task + MEMORY_TASK
        else -> StoryRole.GM.task
    }

    private fun chronology(data: JsonNode): String {
        if (data.path("continuity").path("evidence").isEmpty) return ""
        return CHRONOLOGY
    }

    fun recallQuestion(role: StoryRole, data: JsonNode) = role == StoryRole.GM &&
        data.path("current").path("kind").asText() == "QUESTION" &&
        data.has("newsTopics") &&
        !data.path("continuity").path("evidence").isEmpty

    fun questionGuide(role: StoryRole, data: JsonNode) = if (recallQuestion(role, data)) RECALL_QUESTION else ""

    fun freeScene(role: StoryRole, data: JsonNode): Boolean = role == StoryRole.GM &&
        data.path("current").path("kind").asText() == "FREE" &&
        data.path("current").path("words").asText().isNotBlank()

    private fun activityTask(data: JsonNode): String {
        val keys = data.path("activities").map { it.asText() }.toSet()
        if (data.path("activities").isArray && keys.isEmpty()) {
            return "Определи намерение только по current. Для речи, осмотра или проверки дай NONE с пустым reply. " +
                "Если требуется отдельное действие, уточни его вопросом ASK в reply. Не описывай результат."
        }
        return buildString {
            append(StoryRole.ACTIVITY.task)
            if (keys.any { it == "DUEL" || it.startsWith("DUEL_") }) appendLine(DUEL)
            if (keys.any { it.startsWith("BUY_") }) appendLine(PURCHASE)
            if ("WALK" in keys) appendLine(WALK)
            if ("RETURN" in keys) appendLine(RETURN)
            if (keys.any { it.startsWith("AID_") }) appendLine(AID)
            append(LocalServiceStory.hiringInstruction(keys))
            append(conversationGuide(keys))
        }
    }

    private fun conversationGuide(keys: Set<String>) = buildString {
        if ("SHORT" in keys && "LONG" in keys) append(REST)
        if (keys.size > 1) append(RECALL)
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
    private const val REST = "\nБез явного намерения героя прерваться на отдых исключи SHORT и LONG. Разговор и показ предмета — NONE."
    private const val RECALL =
        "\nЕсли игрок просит собеседника сообщить или напомнить сведения, выбирай NONE. Ответ даст ведущий. " +
            "Не задавай игроку его же вопрос."
    private const val REPAIR =
        "Дай прямую речь собеседника без имён и без вводных слов. Не упоминай героев по имени. " +
            "В development опиши только видимое изменение мира, без реплик и имён. "
    private const val RECALL_QUESTION =
        "\nДля вопроса о том, что участники уже решили или узнали в ходе игры, выбери kind ANSWER и прямо ответь в reply " +
            "по записям continuity.evidence и recent. Для актуальной договорённости возьми последнее подтверждённое " +
            "изменение из outcome. Не добавляй новых условий. development пуст. Обращайся к NEWS_* лишь за местными новостями."
    private val CHRONOLOGY = """

        Свяжи current.words с тем, что уже произошло по этой теме в continuity.evidence.
        Если речь о знакомой вещи или договорённости, прямо напомни последнее подтверждённое условие из outcome.
        Большее position означает более позднюю сцену. recent ещё новее. intention — лишь заявка.
        Не переопределяй значение известных вещей. Слух не отменяет факт. При неясности уточни.
    """.trimIndent()
    private val FREE = """
        Ты ведущий настольной игры. Только current.words происходит сейчас. Играй за мир и его жителей.
        Когда герой что-то осматривает, опиши наблюдаемое. Не повторяй его заявку от первого лица.
        Когда герой к кому-то обратился, начни с прямого ответа собеседника от первого лица на тему current.words.
        При смене занятия покажи, что происходит с предметом внимания. Связывай его с прежним делом лишь по известной причине.
        Не дописывай следующий шаг героя даже в описании последствий. Условие игрока ещё не выполнено.
        Только SCENE меняет историю. Для мирного действия в reply ответь игроку, в development дай одно непустое предложение
        о видимом следствии или препятствии. На предложение назови конкретное условие, согласие или возражение.
        Предложение ещё не исполнено. Не подменяй новое дело прежними заботами и не возвращай отвергнутое.
        Не приписывай героям действия, мысли и слова. Учитывай свидетелей, не раскрывай чужие сведения.
        Для риска, боя, проверки, изменения ресурсов или места — RULE без исхода. При неясности — ASK.
        Для RULE и ASK в reply одна фраза, development пуст.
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

private fun clarificationGuide(role: StoryRole, data: JsonNode): String {
    if (!data.path("clarification").isObject) return ""
    if (role != StoryRole.ACTIVITY && !LocalJourneyStory.freeScene(role, data)) return ""
    return "\nclarification.original — исходная заявка, clarification.recent — последние уточнения hero/gm. " +
        "Каждая такая заявка — не совершённое действие. Свяжи краткий current с последним вопросом gm. " +
        "При этом игрок вправе отменить прежнюю заявку или сменить намерение: последние current-слова имеют приоритет. " +
        "Не исполняй старую заявку автоматически и не считай вопрос gm согласием игрока. " +
        "При недостающем выборе снова ASK; не добавляй цену, кости или последствия уточнения."
}
