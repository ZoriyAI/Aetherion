package ai.aetherion.server

internal fun CampaignSessionV2.offerAid(line: HeroLine, recipient: ResidentKey): CampaignSessionV2 {
    require(recipient in residents.available())
    return copy(
        base = base.copy(pending = line, answer = null, lastRoll = null),
        activity = ActivityKind.AID,
        journey = (journey ?: CampaignJourney()).copy(helping = recipient),
    )
}

internal fun CampaignSessionV2.aidView(): Map<String, Any> {
    val key = requireNotNull(journey?.helping)
    return mapOf(
        "kind" to ActivityKind.AID,
        "person" to residents.person(key, base.story.world),
        "recipient" to key.instance,
        "words" to requireNotNull(base.pending).words,
    )
}

internal fun CampaignSessionV2.decideAid(cmd: CampaignCommand): CampaignSessionV2 {
    cmd.fields()
    val track = requireNotNull(journey)
    val key = requireNotNull(track.helping)
    val ready = track.copy(helping = null)
    if (cmd.verb == CampaignVerb.CANCEL) {
        return copy(base = base.copy(pending = null), activity = null, journey = ready)
    }
    require(cmd.verb == CampaignVerb.CONFIRM && key in residents.available() && actor().canHandleGear())
    val line = requireNotNull(base.pending)
    val deed = DirectAid(cmd.operation, base.revision + 1, base.story.history.size, here(), key)
    val person = residents.person(key, base.story.world)
    val after = record(line, "Вы помогли. Получатель помощи — " + person.take(120) + ".", "Этот поступок запомнит получатель.")
    return copy(base = after, activity = null, journey = ready.copy(deeds = ready.deeds + deed))
}

/** A topic offers a question, never a statement that a person saw something. */
internal class AidMemory(private val game: CampaignSessionV2, private val engine: CampaignBattle, line: HeroLine) {
    private val story = game.base.story
    private val known = game.journey?.deeds.orEmpty()
    private val received = game.receivedHelp()
    private val speaker = game.base.active
    private val listeners = game.residents.available().filterNot { game.residents.ambiguous(story.world, it) }
    private val addressed = game.residents.mentioned(story.world, line.words)
    private val questions = listeners.filter { addressed.isEmpty() || addressed.singleOrNull() == it }.associateBy { "ASK_" + it.name }

    fun topics(): Map<String, String> = if (game.journey == null && received.isEmpty()) {
        emptyMap()
    } else {
        buildMap {
            if (addressed.isEmpty()) {
                put("MY_AID", "Моя помощь")
                put("MY_AID_AND_PURCHASES", "Моя помощь и покупки")
            }
            questions.forEach { (topic, key) -> put(topic, game.residents.person(key, story.world)) }
        }
    }

    fun answer(topic: String): String? {
        if (topic !in topics()) return null
        val person = questions[topic]
        if (person != null) return witness(person)
        val personal = known.lastOrNull { story.history[it.position].hero.seat == speaker }
        val memory = personal?.let { description(it) } ?: "Вашей помощи в журнале пока нет."
        if (topic == "MY_AID") return memory
        val purchases = game.market?.purchases.orEmpty().filter { it.buyer == speaker }
        val recent = purchases.lastOrNull() ?: return "$memory У вас нет покупок."
        val seller = game.district(game.sellerSite(recent)).resident(recent.quote.seller)
        val name = engine.weaponLabel(recent.quote.weapon).take(45)
        return "$memory Последняя покупка — $name. Продавец — " + seller.take(60) + ". Уплачено " + recent.quote.priceCp + " медных."
    }

    private fun witness(key: ResidentKey): String {
        val event = known.lastOrNull { it.recipient == key && it.place == game.here() }
        val name = game.residents.person(key, story.world).take(70)
        val service = if (key in received) "$name помнит помощь исполнителя." else ""
        if (event == null) return service.ifEmpty { "У этого жителя нет личного свидетельства о такой помощи." }
        return listOf("$name помнит помощь. " + description(event), service).filter { it.isNotEmpty() }.joinToString(" ").take(600)
    }

    private fun description(event: DirectAid): String {
        val aid = story.history[event.position].hero
        val place = game.district(event.place)
        val helper = story.group.heroes.single { it.seat == aid.seat }.character
        val person = place.resident(event.recipient)
        val action = aid.words.take(130) + if (aid.words.length > 130) "…" else ""
        return place.place.take(60) + ". Помощь от героя " + helper + ". Получатель — " + person.take(60) + ". «" + action + "»"
    }
}
