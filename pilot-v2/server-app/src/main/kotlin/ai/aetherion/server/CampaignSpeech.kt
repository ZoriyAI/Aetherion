package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignId
import com.fasterxml.jackson.databind.node.ObjectNode

internal fun CampaignCommand.line(): HeroLine {
    fields("line", "confirmed")
    val line = trialJson.treeToValue(input.get("line"), HeroLine::class.java)
    require(input.path("confirmed").isBoolean && (line.kind == MoveKind.QUESTION || input.path("confirmed").booleanValue()))
    require(line.seat == seat)
    return line
}

@JvmRecord
internal data class ActivityOffer(val kind: String, val reply: String) {
    init {
        when {
            kind == "ASK" -> reply.publicLine()
            kind == "RETURN" -> require(reply == FIRST_PLACE || districtKey.matches(reply))
            kind.startsWith("BUY_") -> require(reply.startsWith("weapon:"))
            else -> require(reply.isEmpty())
        }
    }
}

@JvmRecord
internal data class SceneOffer(val kind: String, val reply: String, val development: String)

internal class CampaignSpeech(
    private val director: StoryPort,
    private val recall: EpisodeRecall?,
    private val engine: CampaignBattle,
    audit: DraftAudit,
    private val references: GmReferences? = null,
) {
    private val hire = ServiceDirector(ArchitectGeneration(director, audit))
    private val walk = LocalWalk(director, audit)

    fun propose(id: CampaignId, state: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        val line = cmd.line()
        val base = state.base
        require(base.plan == null || line.kind == MoveKind.QUESTION)
        val actor = state.actors[base.active]
        if (line.kind != MoveKind.QUESTION && actor != null) {
            require(actor.currentHp > 0 && !actor.toCombatant(state.sheet(engine.armorTable)).unableToAct)
        }
        localResponse(state, line, cmd)?.let { return it }
        val context = context(id, state, line)
        val raw = director.propose(StoryRole.GM, context)
        if (line.kind == MoveKind.QUESTION) {
            return modelOutput {
                val offer = decodeStory(raw, SceneOffer::class.java)
                if (offer.serviceQuestion()) {
                    hire.resolve(state, line, cmd, offer.kind)
                } else if (offer.kind.startsWith("NEWS_")) {
                    PlaceNews(state, line).answer(offer, cmd)
                } else {
                    val answer = CampaignMarketAnswers(state, engine).answer(offer, line)
                    state.copy(base = base.respond(line, director, context, answer))
                }
            }
        }
        val proposed = modelOutput { decodeStory(raw, Narration::class.java) }
        return state.copy(base = base.respond(line, director, context, proposed))
    }

    private fun localResponse(state: CampaignSessionV2, line: HeroLine, cmd: CampaignCommand): CampaignSessionV2? {
        val record = PersonalPromiseQuestion.answer(state, line) ?: return classify(state, line, cmd)
        return state.copy(base = state.base.respond(line, director, "", record))
    }

    private fun context(id: CampaignId, state: CampaignSessionV2, line: HeroLine): String {
        val visible = state.withoutPrivateAid()
        val base = visible.base
        val journal = base.story.history.dropLast(6)
        val recalled = try {
            recall?.search(id, line, journal).orEmpty().filter { it in journal }.take(2)
        } catch (_: Exception) {
            emptyList()
        }
        val tree = trialJson.readTree(base.story.context(line, recalled)) as ObjectNode
        tree.set<ObjectNode>("continuity", trialJson.valueToTree(CampaignContinuity.context(state, line)))
        state.includeLocalChange(tree)
        if (line.kind == MoveKind.QUESTION) {
            state.addQuestionTopics(tree, engine, line)
            references?.forQuestion(tree, line) { state.publicView(engine) }
        }
        if (state.battle != null) tree.put("duelClosed", true)
        tree.set<ObjectNode>("people", trialJson.valueToTree(state.residents.publicPeople(base.story.world)))
        tree.put("restMinutesElapsed", state.minute)
        return tree.toString()
    }

    private fun classify(state: CampaignSessionV2, line: HeroLine, cmd: CampaignCommand): CampaignSessionV2? {
        val allowed = engine.available(state, line)
        if (allowed.isEmpty()) return null
        val selection = DuelSelection(state.residents, state.base.story.world, line.words)
        val candidates = allowed.filter { (kind, key) -> key == null || selection.canOffer(key, kind) }
        val context = engine.activityContext(state, line, candidates)
        val raw = director.propose(StoryRole.ACTIVITY, context)
        val offer = modelOutput { decodeStory(raw, ActivityOffer::class.java) }
        if (offer.kind == "NONE") return null
        if (offer.kind == "ASK") {
            val clarification = Narration(NarrationKind.ASK, offer.reply, "")
            return state.copy(base = state.base.respond(line, director, context, clarification))
        }
        modelOutput { require(offer.kind in allowed) }
        if (offer.kind == "WORK") return modelOutput { CommissionDirector(state).propose(line, director) }
        if (offer.kind.startsWith("HIRE_")) return modelOutput { hire.resolve(state, line, cmd, offer.kind) }
        if (offer.kind == "WALK" || offer.kind == "RETURN") {
            return modelOutput { walk.propose(state, line, offer, cmd.operation) }
        }
        return proposeActivity(state, line, offer, allowed[offer.kind], selection, context)
    }

    private fun proposeActivity(
        state: CampaignSessionV2,
        line: HeroLine,
        offer: ActivityOffer,
        target: ResidentKey?,
        selection: DuelSelection,
        context: String,
    ): CampaignSessionV2 {
        if (offer.kind.startsWith("AID_")) {
            if (selection.canOffer(requireNotNull(target), offer.kind)) return state.offerAid(line, requireNotNull(target))
            val ask = Narration(NarrationKind.ASK, "Кому вы хотите помочь?", "")
            return state.copy(base = state.base.respond(line, director, context, ask))
        }
        if (target != null && !selection.matches(target, offer.kind)) {
            val ask = targetQuestion(offer.kind)
            return state.copy(base = state.base.respond(line, director, context, ask))
        }
        if (offer.kind.startsWith("BUY_")) {
            return modelOutput { state.offerPurchase(line, requireNotNull(target), offer.reply, engine.weapons) }
        }
        val activity = if (target == null) ActivityKind.valueOf(offer.kind) else ActivityKind.DUEL
        return state.copy(
            base = state.base.copy(answer = null, pending = line, lastRoll = null),
            activity = activity,
            residents = state.residents.copy(pending = target),
        )
    }

    private fun targetQuestion(kind: String): Narration {
        val query = if (kind.startsWith("BUY_")) "У кого именно вы хотите купить вещь?" else "Что именно вы хотите сделать и с кем?"
        return Narration(NarrationKind.ASK, query, "")
    }
}

private fun CampaignBattle.activityContext(state: CampaignSessionV2, line: HeroLine, allowed: Map<String, ResidentKey?>): String {
    val world = state.base.story.world
    return trialJson.writeValueAsString(
        buildMap<String, Any> {
            put("current", line.words)
            put("person", if (state.residents.neighbours.isEmpty()) world.person else "")
            put("activities", allowed.keys)
            if ("WORK" in allowed) put("workers", CommissionDirector(state).candidates())
            val topics = ServiceTopics(state, line).witnesses().filterKeys { it in allowed }
            if (topics.isNotEmpty()) put("serviceTopics", topics)
            if ("WALK" in allowed) put("place", world.place)
            if ("RETURN" in allowed) put("paths", requireNotNull(state.journey).exits())
            putAll(localPeople(state, allowed))
            if (state.residents.neighbours.isNotEmpty()) {
                put(
                    "targets",
                    allowed.filterKeys { it.startsWith("DUEL") }.filterValues {
                        it != null
                    }.mapValues { state.residents.person(requireNotNull(it.value), world) },
                )
            }
        },
    )
}

/** Keep the selection model blind to the contents of assistance records, even via older episode recall. */
internal fun CampaignSessionV2.withoutPrivateAid(): CampaignSessionV2 {
    val hidden = privateAidPositions()
    if (hidden.isEmpty()) return this
    val story = base.story.copy(history = base.story.history.filterIndexed { index, _ -> index !in hidden })
    return copy(base = base.copy(story = story))
}

internal fun CampaignSessionV2.privateAidPositions() = journey?.deeds.orEmpty().map { it.position }.toSet()

private fun CampaignSessionV2.pathChoices(): Map<String, ResidentKey?> = buildMap {
    put("WALK", null)
    if (!journey?.exits().isNullOrEmpty()) put("RETURN", null)
}

private fun CampaignBattle.localPeople(state: CampaignSessionV2, allowed: Map<String, ResidentKey?>) = buildMap<String, Any> {
    val world = state.base.story.world
    fun describe(key: ResidentKey) = mapOf("person" to state.residents.person(key, world), "need" to state.residents.need(key, world))

    val recipients = allowed.filterKeys { it.startsWith("AID_") }
    if (recipients.isNotEmpty() && (state.residents.neighbours.isNotEmpty() || "WALK" in allowed || "WORK" in allowed)) {
        put("beneficiaries", recipients.mapValues { describe(requireNotNull(it.value)) })
    }
    val items = state.marketOptions(weapons).filterKeys { it in allowed }
    if (items.isNotEmpty()) {
        put("place", world.place)
        put("vendors", items.mapValues { (kind, ids) -> describe(requireNotNull(allowed[kind])) + ("items" to ids) })
    }
}

private fun CampaignSessionV2.addQuestionTopics(tree: ObjectNode, engine: CampaignBattle, line: HeroLine) {
    val services = ServiceTopics(this, line).questions()
    if (services.isNotEmpty()) tree.set<ObjectNode>("serviceTopics", trialJson.valueToTree(services))
    val news = PlaceNews(this, line).topics()
    if (news.isNotEmpty()) tree.set<ObjectNode>("newsTopics", trialJson.valueToTree(news))
    val memory = AidMemory(this, engine, line).topics()
    if (memory.isNotEmpty()) tree.set<ObjectNode>("memoryTopics", trialJson.valueToTree(memory))
    val topics = CampaignMarketAnswers(this, engine).topics()
    if (topics.isNotEmpty()) tree.set<ObjectNode>("marketTopics", trialJson.valueToTree(topics))
}

private fun CampaignBattle.available(state: CampaignSessionV2, line: HeroLine): Map<String, ResidentKey?> {
    if (line.kind != MoveKind.FREE || line.seat !in state.actors) return emptyMap()
    return buildMap {
        put("SHORT", null)
        putAll(state.workChoices())
        putAll(ServiceTopics(state, line).witnesses().mapValues { null })
        if (state.canTravelTogether()) putAll(state.pathChoices())
        val last = state.actor().lastLongRest
        if (last == null || state.minute - last >= 960) put("LONG", null)
        val sales = state.marketOptions(weapons)
        for (key in state.residents.available()) {
            put("AID_" + key.name, key)
            val kind = "BUY_" + key.name
            if (kind in sales) put(kind, key)
            put(if (state.residents.neighbours.isEmpty()) "DUEL" else "DUEL_" + key.name, key)
        }
    }
}

private fun SceneOffer.serviceQuestion(): Boolean {
    val service = kind.startsWith("HIRE_") || kind in setOf("MY_HIRES", "MY_WORK")
    if (service) require(reply.isEmpty() && development.isEmpty())
    return service
}

private fun CampaignSessionV2.workChoices(): Map<String, ResidentKey?> =
    if (CommissionDirector(this).available()) mapOf("WORK" to null) else emptyMap()
