package ai.aetherion.server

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
) {
    fun keys() = ResidentKey.entries.take(1 + neighbours.size)

    fun person(key: ResidentKey, world: Setting) = if (key == ResidentKey.OPENING) world.person else neighbours[key.ordinal - 1].person

    fun need(key: ResidentKey, world: Setting) = if (key == ResidentKey.OPENING) world.need else neighbours[key.ordinal - 1].need

    fun available() = keys().filter { memories[it]?.health?.hp != 0 }

    /** Conservative constraint on the proposal, never a decision to fight. Inflected names still need confirmation. */
    fun mentioned(world: Setting, words: String) = keys().filter { key ->
        val literal = Regex.escape(person(key, world).trim())
        Regex("(?<![\\p{L}\\p{N}_])$literal(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE).containsMatchIn(words)
    }

    fun validate(base: CampaignSessionV1, maxHp: Int) {
        require(previous.size == base.previous.size)
        previous.zip(base.previous).forEach { (people, draft) -> distinct(people, draft.world) }
        distinct(neighbours, base.story.world)
        require(pending == null || pending in available())
        memories.forEach { (id, memory) ->
            require(id in keys() && memory.health.instanceId == id.instance && memory.health.maxHp == maxHp)
            require(memory.fought.isNotEmpty() && base.sheets.keys.containsAll(memory.fought))
        }
    }

    fun publicPeople(world: Setting) = keys().map { key ->
        val hp = memories[key]?.health
        mapOf(
            "person" to person(key, world),
            "need" to need(key, world),
            "down" to (hp?.hp == 0),
            "wounded" to (hp != null && hp.hp in 1 until hp.maxHp),
        )
    }

    fun observe(result: BattleOutcome): SceneResidents {
        val key = result.journal.opponent
        val involved = memories[key]?.fought.orEmpty() + result.actor.hero
        val outcome = EncounterResult.valueOf(result.view["outcome"] as? String ?: "ACTIVE")
        return copy(memories = memories + (key to ResidentMemory(result.resident, outcome, involved)), pending = null)
    }

    companion object {
        fun distinct(people: List<Neighbour>, world: Setting) {
            require(people.size <= 2)
            val names = listOf(world.person) + people.map { it.person }
            require(names.map { it.trim().lowercase() }.distinct().size == names.size)
        }
    }
}
