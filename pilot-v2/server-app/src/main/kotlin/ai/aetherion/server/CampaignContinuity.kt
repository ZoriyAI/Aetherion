package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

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
        val privatePositions = state.privateStoryPositions()
        val publicRecords = story.history.withIndex().filterNot { it.index in privatePositions }
        val older = publicRecords.dropLast(6)
        val selected = involved.flatMap { seat ->
            val records = older.filter { it.value.hero.seat == seat }
            listOfNotNull(records.firstOrNull(), records.lastOrNull())
        }
        val decisions = older.filter { it.value.hero.thread != null }
            .groupBy { it.value.hero.seat to it.value.hero.thread }.values.map { it.last() }
        val fixed = (selected + decisions).distinctBy { it.index }
        val matched = PublicHistoryLookup.supplement(line, older, fixed)
        val evidence = (fixed + matched).sortedBy { it.index }.map {
            PublicStoryEvidence(it.index + 1, it.value.hero, it.value.gm)
        }
        return mapOf(
            "publicHistorySize" to publicRecords.size,
            "partyDecisions" to partyDecisions(story),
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

    /** Separate an unanswered invitation from a refusal. Only discuss threads already acted on. */
    private fun partyDecisions(story: Evening): Map<ThreadName, Map<String, List<Map<String, String>>>> {
        val latest = story.progress()
        val threads = ThreadName.entries.filter { thread -> latest.values.any { thread in it } }
        return threads.associateWith { thread ->
            fun members(kind: MoveKind?) = story.group.heroes.filter { latest[it.seat]?.get(thread) == kind }
                .map { mapOf("seat" to it.seat, "name" to it.character) }
            mapOf("accepted" to members(MoveKind.FOLLOW), "declined" to members(MoveKind.DECLINE), "undecided" to members(null))
        }
    }
}

internal fun CampaignSessionV2.includeResidents(tree: ObjectNode) {
    val world = base.story.world
    tree.set<ObjectNode>("people", trialJson.valueToTree(residents.publicPeople(world)))
    val namesakes = residents.namesakes(base.story.group, world)
    if (namesakes.isNotEmpty()) {
        val people = namesakes.map { residents.person(it, world) }
        tree.set<ObjectNode>("residentNamesakes", trialJson.valueToTree(people))
    }
}
