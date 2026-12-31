package ai.aetherion.server

import java.text.Normalizer

internal enum class ResidentKey(val instance: String) {
    OPENING("resident:opening"),
    SECOND("resident:second"),
    THIRD("resident:third"),
}

internal enum class EncounterResult { ACTIVE, TRUCE, HERO_DEAD, HERO_STABLE, NPC_DOWN }

@JvmRecord
internal data class Neighbour(val person: String, val need: String) {
    init {
        person.publicLine(120)
        need.publicLine(240)
    }
}

@JvmRecord
internal data class ResidentMemory(val health: CampaignResident, val lastEncounter: EncounterResult, val fought: Set<String>)

/** Server-assigned identities. Only public observations are shared with the GM and the table. */
@JvmRecord
internal data class SceneResidents(
    val neighbours: List<Neighbour> = emptyList(),
    val previous: List<List<Neighbour>> = emptyList(),
    val memories: Map<ResidentKey, ResidentMemory> = emptyMap(),
    val pending: ResidentKey? = null,
    val roles: ResidentRoles? = null,
) {
    fun keys() = ResidentKey.entries.take(1 + neighbours.size)

    fun person(key: ResidentKey, world: Setting) = if (key == ResidentKey.OPENING) world.person else neighbours[key.ordinal - 1].person

    fun need(key: ResidentKey, world: Setting) = if (key == ResidentKey.OPENING) world.need else neighbours[key.ordinal - 1].need

    /** Same observed health gates interaction, public projections and speech. */
    private fun down(key: ResidentKey) = memories[key]?.health?.hp == 0

    fun hasDown() = keys().any(::down)

    /** The shorthand for a one-person scene may not nominate a downed resident. */
    fun soleSpeaker(world: Setting) = if (neighbours.isEmpty() && !hasDown()) world.person else ""

    /** The speaker may mention another person later. Only a unique explicit initial address counts. */
    fun directListener(world: Setting, words: String): ResidentKey? {
        val text = normalizeName(words)
        return keys().singleOrNull { key ->
            val name = Regex.escape(normalizeName(person(key, world)))
            Regex("""^$name\s*[,!?:…—–]\s*\S""", RegexOption.IGNORE_CASE).containsMatchIn(text)
        }
    }

    fun available() = keys().filterNot(::down)

    /** Conservative constraint on the proposal, never a decision to fight. Inflected names still need confirmation. */
    fun mentioned(world: Setting, words: String): List<ResidentKey> {
        val normalized = normalizeName(words)
        return keys().filter { key -> mentionsName(normalized, person(key, world)) }
    }

    /** Conservative guard for resident names explicitly negated or excluded from a duel proposal. */
    fun excluded(world: Setting, words: String) = precededBy(
        world,
        words,
        "(?:не(?:\\s+\\p{L}+){0,3}|без|кроме|защищ\\p{L}*|" +
            "not(?:\\s+\\p{L}+){0,3}|don['’]?t(?:\\s+\\p{L}+){0,3}|except|without|spare|protect)",
    )

    /** Asking for mercy can name the intended listener. Only exclude explicit exceptions to the address. */
    fun speechExcluded(world: Setting, words: String) = precededBy(
        world,
        words,
        "(?:не(?:\\s+(?:говорю|обращаюсь|прошу))?(?:\\s+(?:с|со|к|ко|про|для))?|без|кроме|" +
            "not(?:\\s+(?:speaking|talking))?(?:\\s+(?:to|with))?|except|without)",
    )

    private fun precededBy(world: Setting, words: String, prefix: String): List<ResidentKey> {
        val normalized = normalizeName(words)
        return keys().filter { key ->
            val literal = Regex.escape(normalizeName(person(key, world)))
            Regex("(?<![\\p{L}\\p{N}_])$prefix\\s+$literal(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE).containsMatchIn(normalized)
        }
    }

    fun ambiguous(world: Setting, key: ResidentKey): Boolean {
        val name = normalizeName(person(key, world))
        return keys().any { it != key && normalizeName(person(it, world)).equals(name, ignoreCase = true) }
    }

    fun validate(base: CampaignSessionV1, maxHp: Int) {
        roles?.validate(this)
        require(previous.size == base.previous.size)
        previous.zip(base.previous).forEach { (people, draft) -> validateStored(people, draft.world) }
        validateStored(neighbours, base.story.world)
        require(pending == null || pending in available())
        memories.forEach { (id, memory) ->
            require(id in keys() && memory.health.instanceId == id.instance && memory.health.maxHp == maxHp)
            require(memory.fought.isNotEmpty() && base.sheets.keys.containsAll(memory.fought))
        }
    }

    /** A reused display name in an older campaign never joins a resident to a hero. */
    fun namesakes(group: Company, world: Setting): List<ResidentKey> = keys().filter { key ->
        val resident = normalizeName(person(key, world))
        group.heroes.any { resident.equals(normalizeName(it.character), ignoreCase = true) }
    }

    /** The display label can repeat. The identifier is scoped to its actual district. */
    fun identity(key: ResidentKey, place: String) =
        roles?.current?.get(key)?.let { mapOf("id" to residentId(place, key), "role" to it) }.orEmpty()

    fun publicPeople(world: Setting, place: String = FIRST_PLACE) = keys().map { key ->
        val hp = memories[key]?.health
        mapOf(
            "person" to person(key, world),
            "need" to need(key, world),
            "down" to down(key),
            "wounded" to (hp != null && hp.hp in 1 until hp.maxHp),
        ) + identity(key, place)
    }

    fun observe(result: BattleOutcome): SceneResidents {
        val key = result.journal.opponent
        val involved = memories[key]?.fought.orEmpty() + result.actor.hero
        val outcome = EncounterResult.valueOf(result.view["outcome"] as? String ?: "ACTIVE")
        return copy(memories = memories + (key to ResidentMemory(result.resident, outcome, involved)), pending = null)
    }

    companion object {
        /** Maximum accepted name in a new draft, including names retained from valid older saves. */
        const val NAME_LIMIT = 60

        /** Whole-name evidence shared by speech targeting and the opening cast. The caller normalizes the passage once. */
        internal fun mentionsName(normalized: String, name: String): Boolean {
            val literal = Regex.escape(normalizeName(name))
            return Regex("(?<![\\p{L}\\p{N}_])$literal(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE).containsMatchIn(normalized)
        }

        private val spaces = Regex("(?U)\\s+")
        private val negative = Regex("(?<![\\p{L}\\p{N}_])(?:не|not|don['’]?t)(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE)

        fun hasExclusion(words: String) = negative.containsMatchIn(normalizeName(words))

        internal fun normalizeName(text: String) = Normalizer.normalize(text, Normalizer.Form.NFC).trim().replace(spaces, " ")

        // v4 allowed visually identical names. Never merge identities or rewrite history when opening that save.
        private fun validateStored(people: List<Neighbour>, world: Setting) {
            require(people.size <= 2)
            val names = listOf(world.person) + people.map { it.person }
            require(names.map { it.trim().lowercase() }.distinct().size == names.size)
        }

        fun distinct(people: List<Neighbour>, world: Setting) {
            require(people.size <= 2)
            val names = listOf(world.person) + people.map { it.person }
            require(names.map { normalizeName(it).lowercase() }.distinct().size == names.size)
        }
    }
}

/** A resident's account requires one listener. A rejected name never defaults to a neighbour. */
internal fun SceneResidents.questionWitness(world: Setting, words: String): ResidentKey? {
    val named = mentioned(world, words)
    val candidates = if (named.isEmpty()) keys() else named - speechExcluded(world, words).toSet()
    val present = available()
    val witness = candidates.singleOrNull() ?: directListener(world, words)?.takeIf { namedListener ->
        candidates.filter { it in present }.singleOrNull() == namedListener
    }
    return witness?.takeIf { it in present && !ambiguous(world, it) }
}
