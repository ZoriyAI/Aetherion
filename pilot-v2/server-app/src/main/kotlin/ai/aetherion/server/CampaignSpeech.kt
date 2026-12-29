package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignId
import com.fasterxml.jackson.databind.node.ObjectNode

internal fun CampaignCommand.line(inBattle: Boolean = false): HeroLine {
    val localized = inBattle && input.has("promptLocale")
    if (localized) fields("line", "confirmed", "promptLocale") else fields("line", "confirmed")
    val line = trialJson.treeToValue(input.get("line"), HeroLine::class.java)
    require(input.path("confirmed").isBoolean && (line.kind == MoveKind.QUESTION || input.path("confirmed").booleanValue()))
    if (localized) require(line.kind == MoveKind.FREE)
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
    recall: EpisodeRecall?,
    private val engine: CampaignBattle,
    audit: DraftAudit,
    private val references: GmReferences? = null,
) {
    private val scene = SpeechScene(recall, engine, references)
    private val hire = ServiceDirector(ArchitectGeneration(director, audit))
    private val walk = LocalWalk(director, audit)

    fun propose(id: CampaignId, state: CampaignSessionV2, cmd: CampaignCommand, clarification: ObjectNode? = null): CampaignSessionV2 {
        val line = cmd.line()
        val base = state.base
        require(base.plan == null || line.kind == MoveKind.QUESTION)
        val actor = state.actors[base.active]
        if (line.kind != MoveKind.QUESTION && actor != null) {
            require(actor.currentHp > 0 && !actor.toCombatant(state.sheet(engine.armorTable)).unableToAct)
        }
        val history = CampaignAccountReview(state, line, director)
        localResponse(state, line, cmd, history, clarification)?.let { return it }
        val context = scene.context(id, state, line, history, clarification)
        val prompt = history.focus(context)
        if (line.kind == MoveKind.QUESTION) {
            return modelOutput {
                val offer = WitnessInquiry(director, line.words).question(prompt)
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
        val raw = director.propose(StoryRole.GM, prompt)
        val proposed = modelOutput {
            val narration = CampaignFreeVoice.checked(line, prompt, base.story.group, raw, director, context)
            CampaignThreadReaction.validate(line, base.story.group, narration)
            narration
        }
        return state.copy(base = base.respond(line, director, context, proposed))
    }

    private fun localResponse(
        state: CampaignSessionV2,
        line: HeroLine,
        cmd: CampaignCommand,
        history: CampaignAccountReview,
        clarification: ObjectNode?,
    ): CampaignSessionV2? {
        if (clarification == null && state.base.pending == null) {
            CompanionSpeech.record(state, line, director)?.let { return it }
        }
        // A reviewed wage table is not a model quote. Never route player prices through this branch.
        references?.exact(line)?.let { answer ->
            return state.copy(base = state.base.respond(line, director, "", answer))
        }
        state.handsClarification(line, RuleLanguage.RU)?.let { return it }
        val record = PersonalPromiseQuestion.answer(state, line)
            ?: CampaignDeedQuestion.answer(state, line)
            ?: return classify(state, line, cmd, history, clarification) ?: history.respond(state)
        return state.copy(base = state.base.respond(line, director, "", record))
    }

    private fun classify(
        state: CampaignSessionV2,
        line: HeroLine,
        cmd: CampaignCommand,
        history: CampaignAccountReview,
        clarification: ObjectNode?,
    ): CampaignSessionV2? {
        val allowed = engine.available(state, line)
        if (allowed.isEmpty()) return null
        val selection = DuelSelection(state.residents, state.base.story.world, line.words)
        val context = engine.activityContext(state, line, selection.candidates(allowed), clarification)
        val offer = director.classifyActivity(context, line.words)
        if (offer.routesToOrdinarySpeech(line, director)) return null
        if (offer.kind == "ASK") {
            return history.clarify(state, offer.reply)
        }
        modelOutput { require(offer.kind in allowed) }
        if (offer.kind == "WORK") return modelOutput { CommissionDirector(state).propose(line, director) }
        if (offer.kind.startsWith("HIRE_")) return modelOutput { hire.resolve(state, line, cmd, offer.kind) }
        if (offer.kind == "WALK" || offer.kind == "RETURN") {
            return history.respond(state) ?: modelOutput { walk.propose(state, line, offer, cmd.operation) }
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
}

private fun DuelSelection.candidates(allowed: Map<String, ResidentKey?>) =
    allowed.filter { (kind, key) -> key == null || canOffer(key, kind) }

private fun targetQuestion(kind: String): Narration {
    val query = if (kind.startsWith("BUY_")) "У кого именно вы хотите купить вещь?" else "Что именно вы хотите сделать и с кем?"
    return Narration(NarrationKind.ASK, query, "")
}

private fun CampaignBattle.activityContext(
    state: CampaignSessionV2,
    line: HeroLine,
    allowed: Map<String, ResidentKey?>,
    clarification: ObjectNode?,
): String {
    val world = state.base.story.world
    return trialJson.writeValueAsString(
        buildMap<String, Any> {
            put("current", line.words)
            if (clarification != null) put("clarification", clarification)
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
