package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

/** Public story positions are stable within the persisted append-only Evening history, not database event IDs. */
@JvmRecord
internal data class PublicStoryEvidence(val position: Int, val intention: HeroLine, val outcome: Narration)

/** Mechanical account review reads the original chain without materializing advisory GM evidence. */
internal class PublicContinuity(val chain: List<RelatedOutcome>, projectFields: () -> Map<String, Any>) {
    val fields: Map<String, Any> by lazy(projectFields)
    val accounts = chain.takeLast(3)
}

/** This projection deliberately has no access to the internal command log, sheets, rolls or draft versions. */
internal object CampaignContinuity {
    /** Shared boundary between recent visible outcomes and earlier evidence or semantic recall. */
    const val RECENT_LIMIT = 6

    fun context(state: CampaignSessionV2, line: HeroLine, planner: PortfolioPlanner = AdvisoryPortfolio): Map<String, Any> =
        project(state, line, planner).fields

    /** Public filtering is captured once; optional advice runs at most once, when [PublicContinuity.fields] is read. */
    fun project(state: CampaignSessionV2, line: HeroLine, planner: PortfolioPlanner = AdvisoryPortfolio): PublicContinuity {
        val story = state.base.story
        story.requireSeat(line)
        val encounters = state.residents.memories.filterValues { line.seat in it.fought }
        val involved = encounters.values.flatMap { it.fought }.toSet() + line.seat
        val privatePositions = state.privateStoryPositions()
        val publicRecords = story.history.withIndex().filterNot { it.index in privatePositions }
        val remarks = state.statementPositions()
        val outcomes = publicRecords.filterNot { it.index in remarks }
        val older = outcomes.dropLast(RECENT_LIMIT)
        val fixed = fixedExcerpts(older, involved)
        val matched = PublicHistoryLookup.select(line, older, fixed, outcomes.takeLast(RECENT_LIMIT), planner)
        val statements = publicRecords.takeLast(RECENT_LIMIT).filter { it.index in remarks }.map { it.value.hero }
        return PublicContinuity(matched.chain) {
            val result = mutableMapOf<String, Any>(
                "publicHistorySize" to publicRecords.size,
                "partyDecisions" to partyDecisions(story),
                "evidence" to evidence(fixed, matched),
                "residentEncounters" to encounters.map { (key, memory) ->
                    mapOf(
                        "resident" to key.instance,
                        "person" to state.residents.person(key, story.world),
                        "lastEncounter" to memory.lastEncounter,
                        "participants" to memory.fought.sorted(),
                    )
                },
            )
            if (statements.isNotEmpty()) result["statementsOnly"] = statements
            val accounts = matched.chain.takeLast(3)
            if (accounts.isNotEmpty()) result["relatedOutcomes"] = accounts
            result
        }
    }

    /** The display order and references remain the original append positions, regardless of advisory selection. */
    private fun evidence(fixed: List<IndexedValue<Exchange>>, matched: HistorySelection): List<PublicStoryEvidence> =
        (fixed + matched.excerpts).sortedBy { it.index }.map {
            PublicStoryEvidence(it.index + 1, it.value.hero, it.value.gm)
        }

    private fun fixedExcerpts(older: List<IndexedValue<Exchange>>, involved: Set<String>): List<IndexedValue<Exchange>> {
        val selected = involved.flatMap { seat ->
            val records = older.filter { it.value.hero.seat == seat }
            listOfNotNull(records.firstOrNull(), records.lastOrNull())
        }
        val decisions = older.filter { it.value.hero.thread != null }
            .groupBy { it.value.hero.seat to it.value.hero.thread }.values.map { it.last() }
        return (selected + decisions).distinctBy { it.index }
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
    tree.set<ObjectNode>("people", trialJson.valueToTree(residents.publicPeople(world, here())))
    val namesakes = residents.namesakes(base.story.group, world)
    if (namesakes.isNotEmpty()) {
        val people = namesakes.map { residents.person(it, world) }
        tree.set<ObjectNode>("residentNamesakes", trialJson.valueToTree(people))
    }
}
