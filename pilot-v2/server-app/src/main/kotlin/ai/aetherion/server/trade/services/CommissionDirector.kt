package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole

/** Aliases last one proposal. A model never supplies a campaign object key. */
internal class CommissionDirector(private val game: CampaignSessionV2) {
    private val workers = game.availableWorkers().entries.mapIndexed { index, entry -> "W" + (index + 1) to entry }.toMap()
    private val recipients = game.recipients()
    private val world = game.base.story.world

    fun available() = workers.isNotEmpty() && recipients.isNotEmpty() && game.actor().canHandleGear()

    fun candidates() = workers.mapValues { (_, entry) ->
        val terms = entry.value.entry.terms
        mapOf("person" to terms.person, "work" to terms.work)
    }

    private fun context(line: HeroLine): String {
        val tree = trialJson.createObjectNode().put("serviceAssignment", true).put("place", world.place).put("current", line.words)
        val staff = tree.putObject("workers")
        val customers = tree.putObject("recipients")
        workers.forEach { (key, entry) ->
            val terms = entry.value.entry.terms
            staff.putObject(key).put("person", terms.person).put("work", terms.work).put("asset", terms.asset)
                .put("remainingMinutes", entry.value.contract.remaining(game.minute))
        }
        for (id in recipients) {
            customers.putObject(id.name).put("person", game.residents.person(id, world)).put("need", game.residents.need(id, world))
        }
        return tree.toString()
    }

    fun propose(line: HeroLine, director: StoryPort): CampaignSessionV2 {
        require(available())
        val raw = director.propose(StoryRole.GM, context(line))
        val result = decodeStory(raw, WorkDecision::class.java)
        if (result.scope != WorkScope.LOCAL_DUTY) return clarify(result.message())
        val executor = requireNotNull(workers[result.worker])
        val recipient = requireNotNull(recipients.singleOrNull { it.name == result.recipient })
        val task = WorkOffer(executor.key, recipient, result.duration())
        task.check(game)
        if (!matches(line.words, recipient, executor.key)) {
            return clarify("Уточните, кто из нанятых исполнителей должен помочь и кому.")
        }
        return game.copy(
            activity = ActivityKind.WORK,
            base = game.base.copy(answer = null, pending = line, lastRoll = null),
            commissions = (game.commissions ?: CommissionBook()).copy(pending = task),
        )
    }

    private fun matches(words: String, recipient: ResidentKey, selected: String): Boolean {
        val normalized = SceneResidents.normalizeName(words)
        val cast = game.residents.mentioned(world, normalized)
        if (SceneResidents.hasExclusion(words) || game.residents.excluded(world, words).isNotEmpty()) return false
        if (cast.singleOrNull() != recipient && (cast.isNotEmpty() || recipients.size > 1)) return false
        return matchesWorker(normalized, selected)
    }

    private fun matchesWorker(normalized: String, selected: String): Boolean {
        val named = game.providers().filterValues { worker ->
            worker.entry.client == game.base.active && worker.entry.terms.mentionedIn(normalized)
        }
        if (named.isEmpty()) return workers.size == 1
        // Keep unavailable local contracts in identity resolution: a busy or expired
        // named worker must never be replaced by the sole free candidate.
        val local = named.filterValues { it.entry.place == game.here() }
        val localNames = local.values.map { SceneResidents.normalizeName(it.entry.terms.person).lowercase() }.toSet()
        // A historical namesake elsewhere is not another local candidate. A distinct
        // named remote worker still makes the request unresolved, even beside a local name.
        if (named.values.any { SceneResidents.normalizeName(it.entry.terms.person).lowercase() !in localNames }) return false
        return selected in local && local.values.map { it.entry.key() }.distinct().size == 1
    }

    private fun clarify(reply: String) = game.copy(base = game.base.copy(answer = Narration(NarrationKind.ASK, reply, ""), lastRoll = null))
}

internal enum class WorkScope { RISK, OUTSIDE, UNCLEAR, REFUSE, LOCAL_DUTY }

@JvmRecord
internal data class WorkDecision(val scope: WorkScope, val worker: String, val recipient: String, val minutes: String, val reply: String) {
    fun duration(): Int {
        require(reply.isEmpty())
        return requireNotNull(workDurations.singleOrNull { it.toString() == minutes })
    }

    fun message(): String {
        if (worker.isNotEmpty() || recipient.isNotEmpty() || minutes.isNotEmpty() || reply.isBlank()) {
            return "Исполнитель пока не согласился. Уточните, что ему нужно сделать в рамках договора."
        }
        reply.publicLine(200)
        require(monetaryTerms(reply).isEmpty())
        return reply
    }
}
