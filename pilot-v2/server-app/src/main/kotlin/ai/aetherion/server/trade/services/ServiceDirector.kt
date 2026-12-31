package ai.aetherion.server

import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.node.ObjectNode

/** A witness is the source, never the owner by implication. A question can reveal terms but cannot open a debit. */
internal class ServiceTopics(private val game: CampaignSessionV2, line: HeroLine) {
    private val cast = game.residents
    private val world = game.base.story.world
    private val mentioned = cast.mentioned(world, line.words)
    private val eligible = cast.available().filterNot { cast.ambiguous(world, it) }
    val witness = when {
        line.kind == MoveKind.QUESTION -> cast.questionWitness(world, line.words)
        SceneResidents.hasExclusion(line.words) -> null
        mentioned.isEmpty() && cast.keys().size == 1 -> eligible.singleOrNull()
        else -> mentioned.singleOrNull()?.takeIf { it in eligible }
    }

    fun witnesses(): Map<String, String> = when {
        game.base.active !in game.actors || eligible.isEmpty() -> emptyMap()
        witness == null -> mapOf("HIRE_CLARIFY" to "Уточнить собеседника")
        else -> mapOf("HIRE_" + witness.name to cast.person(witness, world))
    }

    fun questions() = buildMap {
        putAll(witnesses())
        if (game.personalWork() != null) put("MY_WORK", "Мои поручения исполнителям. Готовность, остаток срока, получатель.")
        if (!game.services?.personal(
                game.base.active,
            ).isNullOrEmpty()
        ) {
            put(
                "MY_HIRES",
                "У этого героя есть подтверждённый договор. Кто нанят, на какой срок, сколько уплачено или осталось времени.",
            )
        }
    }
}

internal class ServiceDirector(private val architect: ArchitectGeneration) {
    fun resolve(game: CampaignSessionV2, line: HeroLine, cmd: CampaignCommand, topic: String): CampaignSessionV2 {
        val topics = ServiceTopics(game, line)
        require(topic in if (line.kind == MoveKind.QUESTION) topics.questions() else topics.witnesses())
        if (topic == "MY_WORK" || topic == "MY_HIRES") {
            return game.notifyClient(PersonalServiceLog(game).answer(line, topic == "MY_WORK"))
        }
        val book = game.services ?: ServiceBook()
        val witness = topics.witness ?: return game.notifyClient("У кого вы хотите узнать об исполнителе?")
        val known = book.knownTo(line.seat, witness, game.here())
        val previous = book.previous(game.base, cmd)?.let { known[it] }
        if (previous != null) return game.consider(line, book, previous)
        return inquire(game, line, cmd, witness, known)
    }

    private fun inquire(
        game: CampaignSessionV2,
        line: HeroLine,
        cmd: CampaignCommand,
        witness: ResidentKey,
        known: Map<String, ServiceContact>,
    ): CampaignSessionV2 {
        val district = game.district()
        val context = trialJson.createObjectNode().put("serviceInquiry", true).put("witness", district.resident(witness))
            .put("need", game.residents.need(witness, game.base.story.world)).put("place", district.place)
            .put("premise", game.base.story.group.premise).put("opening", district.opening).put("current", line.words)
        game.includeLocalChange(context)
        if (game.residents.hasDown()) game.includeResidents(context)
        context.set<ObjectNode>("contacts", trialJson.valueToTree(known.mapValues { it.value.terms }))
        return architect.validated(context) { raw ->
            val result = parseIntroduction(raw, known.keys)
            val contact = when {
                result.reply.isNotEmpty() -> return@validated game.notifyClient(result.reply)
                result.terms == null -> known.getValue(result.kind)
                else -> game.introduce(cmd, witness, result.terms)
            }
            game.consider(line, game.services ?: ServiceBook(), contact)
        }
    }

    private fun ServiceBook.knownTo(seat: String, witness: ResidentKey, place: String) =
        contacts.filterValues { it.client == seat && it.witness == witness && it.place == place }

    private fun CampaignSessionV2.introduce(cmd: CampaignCommand, witness: ResidentKey, terms: ServiceTerms): ServiceContact {
        val name = SceneResidents.normalizeName(terms.person)
        fun same(other: String) = SceneResidents.normalizeName(other).equals(name, ignoreCase = true)
        val site = district()
        draftRequirement(site.people.keys().none { same(site.resident(it)) }, "PROVIDER_IS_RESIDENT")
        draftRequirement(base.story.group.heroes.none { same(it.character) }, "PROVIDER_IS_HERO")
        // A hidden referral for another seat must not trigger a retry or veto this proposal.
        val collision = services?.contacts.orEmpty().values.any {
            it.client == cmd.seat && it.place == here() && same(it.terms.person)
        }
        draftRequirement(!collision, "PROVIDER_CONFLICT")
        return ServiceContact(cmd.operation, cmd.expected + 1, cmd.seat, here(), witness, terms)
    }

    private fun CampaignSessionV2.consider(line: HeroLine, book: ServiceBook, entry: ServiceContact): CampaignSessionV2 {
        val known = book.copy(declined = null, contacts = book.contacts + (entry.key() to entry))
        val state = copy(services = known)
        val description = district().resident(entry.witness).take(70) + " рекомендует. " + entry.terms.describe()
        return when {
            known.active(entry.key(), minute) -> state.notifyClient("$description Договор уже действует.")
            line.kind == MoveKind.QUESTION -> state.notifyClient(description)
            !entry.affordable(this) -> state.notifyClient("$description Для найма не хватает средств.")
            else -> state.copy(
                base = base.copy(pending = line, answer = null, lastRoll = null),
                activity = ActivityKind.HIRE,
                services = known.copy(pending = entry.key()),
            )
        }
    }

    private fun CampaignSessionV2.notifyClient(text: String) = copy(base = base.copy(answer = Narration(NarrationKind.ANSWER, text, "")))
}

private data class Introduction(val kind: String, val terms: ServiceTerms? = null, val reply: String = "")

private fun parseIntroduction(raw: String, known: Set<String>): Introduction {
    val node = serviceObject(raw)
    val kind = node.path("kind").textValue()
    val reply = node.path("reply").textValue()
    val rate = WorkRate.entries.singleOrNull { it.name == kind }
    if (rate == null) {
        draftRequirement(listOf("person", "work", "asset").all { node.path(it).textValue().isEmpty() }, "UNEXPECTED_TERMS")
        if (kind == "NONE" || kind == "ASK") {
            draftText(node, "reply", 200)
            return Introduction(kind, reply = reply)
        }
        draftRequirement(kind in known && reply.isEmpty(), "UNKNOWN_SERVICE")
        return Introduction(kind)
    }
    draftRequirement(reply.isEmpty(), "UNEXPECTED_REPLY")
    draftText(node, "person", 60)
    draftText(node, "work", 120)
    val asset = node.path("asset").textValue()
    draftRequirement(asset.isEmpty() || rate != WorkRate.UNTRAINED, "ASSET_REQUIRES_SKILL")
    if (asset.isNotEmpty()) draftText(node, "asset", 80)
    return Introduction(kind, ServiceTerms(node.path("person").textValue(), node.path("work").textValue(), asset, rate))
}

private fun serviceObject(raw: String): ObjectNode {
    draftRequirement(raw.length in 2..4096, "DOCUMENT_SIZE")
    val node = try {
        trialJson.readTree(raw) as? ObjectNode ?: throw InvalidCampaignDraft("OBJECT_REQUIRED")
    } catch (failure: JsonProcessingException) {
        throw InvalidCampaignDraft("MALFORMED_JSON", failure)
    }
    val fields = setOf("kind", "person", "work", "asset", "reply")
    draftRequirement(node.fieldNames().asSequence().toSet() == fields, "SERVICE_FIELDS")
    draftRequirement(node.all { it.isTextual && monetaryTerms(it.textValue()).isEmpty() }, "INVALID_SERVICE")
    return node
}
