package ai.aetherion.server

/** Public story positions are stable within the persisted append-only Evening history, not database event IDs. */
@JvmRecord
internal data class PublicStoryEvidence(val position: Int, val intention: HeroLine, val outcome: Narration)

/** This projection deliberately has no access to the internal command log, sheets, rolls or draft versions. */
internal object CampaignContinuity {
    fun context(state: CampaignSessionV2, line: HeroLine): Map<String, Any> {
        val story = state.base.story
        story.requireSeat(line)
        val encounters = state.residents.memories.filterValues { line.seat in it.fought }
        val involved = encounters.values.flatMap { it.fought }.toSet() + line.seat
        val older = story.history.dropLast(6).withIndex().toList()
        val selected = involved.flatMap { seat ->
            val records = older.filter { it.value.hero.seat == seat }
            listOfNotNull(records.firstOrNull(), records.lastOrNull())
        }
        val decisions = older.filter { it.value.hero.thread != null }
            .groupBy { it.value.hero.seat to it.value.hero.thread }.values.map { it.last() }
        val evidence = (selected + decisions).distinctBy { it.index }.sortedBy { it.index }.map {
            PublicStoryEvidence(it.index + 1, it.value.hero, it.value.gm)
        }
        return mapOf(
            "publicHistorySize" to story.history.size,
            "evidence" to evidence,
            "residentEncounters" to encounters.map { (key, memory) ->
                mapOf(
                    "resident" to key.instance,
                    "person" to state.residents.person(key, story.world),
                    "lastEncounter" to memory.lastEncounter,
                    "participants" to memory.fought.sorted(),
                )
            },
        )
    }
}
