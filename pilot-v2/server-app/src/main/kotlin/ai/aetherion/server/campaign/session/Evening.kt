package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort

internal const val PUBLIC_LINE_LIMIT = 600

internal fun String.isPublicLine(limit: Int = PUBLIC_LINE_LIMIT) =
    isNotBlank() && length <= limit && none { it.isISOControl() || it.category == CharCategory.FORMAT }

internal fun String.publicLine(limit: Int = PUBLIC_LINE_LIMIT) {
    require(isPublicLine(limit))
}

@JvmRecord
@com.fasterxml.jackson.databind.annotation.JsonDeserialize(using = CompanyReader::class)
internal data class Company(
    val starter: String,
    val premise: String,
    val heroes: List<TrialHero>,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val worldTerms: WorldTerms? = null,
) {
    init {
        premise.publicLine(1000)
        require(heroes.size in 1..4)
        require(heroes.map { it.seat } == (1..heroes.size).map { "p$it" })
        require(heroes.any { it.seat == starter })
        heroes.forEach {
            it.character.publicLine(60)
            it.skin?.publicLine(80)
            it.originId?.let { id ->
                val setting = requireNotNull(worldTerms?.setting)
                val origins = requireNotNull(setting.origins)
                val index = origins.indexOfFirst { origin -> origin.id == id }
                require(index >= 0 && it.heritage == setting.peoples[index])
            }
        }
    }
}

@JvmRecord
internal data class Setting(
    val place: String,
    val person: String,
    val need: String,
    val opening: String,
    val central: String,
    val side: String,
) {
    init {
        listOf(place, person, need, opening, central, side).forEach { it.publicLine() }
        require(central.trim() != side.trim())
    }
}

internal class UnrecordedDecision : IllegalArgumentException()

internal enum class MoveKind { QUESTION, FREE, FOLLOW, DECLINE }
internal enum class ThreadName { CENTRAL, SIDE }
internal enum class NarrationKind { SCENE, ANSWER, ASK, RULE }

@JvmRecord
internal data class HeroLine(val seat: String, val kind: MoveKind, val thread: ThreadName?, val words: String) {
    init {
        words.publicLine(512)
        require((kind in setOf(MoveKind.DECLINE, MoveKind.FOLLOW)) == (thread != null))
    }
}

@JvmRecord
internal data class Narration(val kind: NarrationKind, val reply: String, val development: String) {
    init {
        reply.publicLine()
        if (kind == NarrationKind.SCENE) development.publicLine() else require(development.isEmpty())
    }
}

@JvmRecord
internal data class Exchange(val hero: HeroLine, val gm: Narration) {
    init {
        require(hero.kind != MoveKind.QUESTION && gm.kind == NarrationKind.SCENE)
    }
}

@JvmRecord
internal data class Evening(val group: Company, val world: Setting, val history: List<Exchange>) {
    init {
        history.forEach { requireSeat(it.hero) }
    }

    fun requireSeat(line: HeroLine) = require(group.heroes.any { it.seat == line.seat })
    fun progress() = history.map { it.hero }.filter { it.thread != null }.groupBy { it.seat }.mapValues { (_, actions) ->
        actions.associate { requireNotNull(it.thread) to it.kind }
    }

    /** A new goal is not an invitation to pitch the initial hooks again. */
    private fun contextWorld(line: HeroLine): Map<String, String> = buildMap {
        val decisions = progress()[line.seat].orEmpty()
        put("place", world.place)
        put("person", world.person)
        put("need", world.need)
        put("opening", world.opening)
        for ((thread, idea) in mapOf(ThreadName.CENTRAL to world.central, ThreadName.SIDE to world.side)) {
            val active = decisions[thread] == MoveKind.FOLLOW
            val openQuestion = line.kind == MoveKind.QUESTION && decisions[thread] != MoveKind.DECLINE
            if (active || openQuestion || line.thread == thread) put(thread.name.lowercase(), idea)
        }
    }

    fun context(line: HeroLine, recalled: List<Exchange> = emptyList()) = trialJson.writeValueAsString(
        buildMap {
            put("group", group.narrationGroup(line))
            put("world", contextWorld(line))
            put("lastDecisions", progress())
            if (recalled.isNotEmpty()) put("recalled", recalled)
            put("recent", history.takeLast(CampaignContinuity.RECENT_LIMIT))
            put("current", line)
        },
    )
}

/** A GM proposal can only append attributed fiction. It cannot supply a decision, identity, roll or resource delta. */
internal class EveningTable(
    private val storage: CampaignStoragePort,
    private val pin: CampaignCatalogPin,
    private val director: StoryPort,
) {
    private val format = "public-evening-1"

    fun start(id: CampaignId, group: Company): Evening {
        require(storage.load(id) == null)
        val text = director.propose(StoryRole.ARCHITECT, trialJson.writeValueAsString(group.architectGroup()))
        val world = decodeStory(text, Setting::class.java)
        return Evening(group, world, emptyList()).also { write(id, it, null) }
    }

    fun play(id: CampaignId, version: Long, line: HeroLine, confirmed: Boolean): Narration? {
        val base = read(id)
        require(version == base.history.size.toLong())
        base.requireSeat(line)
        if (!confirmed && line.kind != MoveKind.QUESTION) return null
        val response = director.propose(StoryRole.GM, base.context(line))
        val gm = decodeStory(response, Narration::class.java)
        if (line.kind == MoveKind.QUESTION) require(gm.kind != NarrationKind.SCENE)
        if (line.thread != null && gm.kind != NarrationKind.SCENE) throw UnrecordedDecision()
        if (gm.kind == NarrationKind.SCENE) {
            val next = base.copy(history = base.history + Exchange(line, gm))
            write(id, next, version)
        }
        return gm
    }

    fun read(id: CampaignId): Evening {
        val save = requireNotNull(storage.load(id))
        require(save.engineVersion == format && save.saveSchemaVersion == 1 && save.pin == pin)
        val result = trialJson.readValue(save.payload, Evening::class.java)
        require(result.history.size.toLong() == save.stateVersion)
        return result
    }

    private fun write(id: CampaignId, story: Evening, expected: Long?) {
        val payload = trialJson.writeValueAsString(story)
        storage.save(CampaignSave(id, 1, format, pin, story.history.size.toLong(), payload), expected)
    }
}

internal fun <T> decodeStory(text: String, type: Class<T>): T {
    require(text.length in 2..8192)
    val tree = trialJson.readTree(text)
    require(tree.isObject && tree.all { it.isTextual })
    return trialJson.treeToValue(tree, type)
}
