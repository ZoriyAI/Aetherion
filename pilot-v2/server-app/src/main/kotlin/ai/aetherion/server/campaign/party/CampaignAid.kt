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
    private val addressed = game.residents.mentioned(story.world, line.words)
    private val listener = game.residents.questionWitness(story.world, line.words)

    fun topics(): Map<String, String> = if (game.journey == null && received.isEmpty()) {
        emptyMap()
    } else {
        buildMap {
            if (addressed.isEmpty()) {
                put("MY_AID", "Моя помощь")
                put("MY_AID_AND_PURCHASES", "Моя помощь и покупки")
            }
            listener?.let { put("ASK_" + it.name, game.residents.person(it, story.world)) }
        }
    }

    fun answer(topic: String): String? {
        if (topic !in topics()) return null
        if (topic.startsWith("ASK_")) return witness(requireNotNull(listener))
        val memory = describe(game.myDeeds())
        if (topic == "MY_AID") return memory
        val purchases = game.myPurchases()
        if (purchases.isEmpty()) return "$memory У вас нет покупок."
        val sale = purchases.singleOrNull()
            ?: return "$memory Ваших покупок — ${purchases.size}. Подробности в разделе «Мои покупки и помощь»."
        val seller = game.district(game.sellerSite(sale)).resident(sale.quote.seller)
        val name = engine.weaponLabel(sale.quote.weapon).take(45)
        return "$memory Покупка — $name. Продавец — " + seller.take(60) + ". Уплачено " + sale.quote.priceCp + " медных."
    }

    private fun witness(key: ResidentKey): String {
        val events = known.filter { it.recipient == key && it.place == game.here() }
        val personal = events.filter { story.history[it.position].hero.seat == game.base.active }
        val name = game.residents.person(key, story.world).take(70)
        val service = if (key in received) "$name помнит помощь исполнителя." else ""
        // Standing is a world fact, but private aid must not become a public projection
        // for another hero. Only the helper's own witness inquiry may reveal its level.
        val goodwill = if (personal.isNotEmpty()) "Доверие $name выросло после помощи: ${personal.size}." else ""
        val direct = when {
            personal.isNotEmpty() -> describe(personal)
            events.isNotEmpty() -> "$name помнит помощь другого героя."
            else -> ""
        }
        return listOf(direct, service, goodwill).filter { it.isNotEmpty() }.joinToString(" ")
            .ifEmpty { "У этого жителя нет личного свидетельства о такой помощи." }
    }

    private fun describe(events: List<DirectAid>): String {
        if (events.isEmpty()) return "Вашей помощи в журнале пока нет."
        val event = events.singleOrNull()
            ?: return "Записей о вашей помощи — ${events.size}. Подробности в разделе «Мои покупки и помощь»."
        val aid = story.history[event.position].hero
        val place = game.district(event.place)
        val helper = story.group.heroes.single { it.seat == aid.seat }.character
        val person = place.resident(event.recipient)
        val action = aid.words.take(130) + if (aid.words.length > 130) "…" else ""
        return place.place.take(60) + ". Помощь от героя " + helper + ". Получатель — " + person.take(60) + ". «" + action + "»"
    }
}
