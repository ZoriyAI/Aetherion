package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HitDieSpend
import ai.aetherion.rules.RestInterruption
import ai.aetherion.rules.ShortRest

@JvmRecord
internal data class RestSetup(
    val owner: String,
    val hp: Int,
    val maximum: Int,
    val constitution: Int,
    val available: List<Int>,
    val minutes: Int,
    val interruptions: Set<RestInterruption>,
) {
    fun completed(): ShortRest = ShortRest.complete(
        ActorId(owner),
        HitPoints(hp),
        HitPoints(maximum),
        AbilityScore(constitution),
        available.map(::DieSides),
        minutes,
        interruptions,
    )
}

@JvmRecord
internal data class RestJournal(val setup: RestSetup, val spent: List<ThrownFace>, val closed: Boolean) {
    fun revision(): Long = spent.size.toLong() + if (closed) 1 else 0

    fun replay(): RestView {
        var current = setup.completed()
        var last: HitDieSpend? = null
        for (roll in spent) {
            val step = current.spend(current.owner, DieSides(roll.sides), DicePort { roll.result })
            current = step.remaining
            last = step.spend
        }
        return RestView(revision(), current, last, closed)
    }
}

internal data class RestView(val revision: Long, val rest: ShortRest, val last: HitDieSpend?, val closed: Boolean)

internal sealed interface RestDecision {
    data class Spend(val sides: DieSides) : RestDecision
    data object Finish : RestDecision
}

/** One trusted, completed rest per record. Reopening never draws a random number. */
internal class RestTrial(private val storage: CampaignStoragePort, private val pin: CampaignCatalogPin, private val dice: DicePort) {
    private val format = "short-rest-1"

    fun start(id: CampaignId, setup: RestSetup): RestView {
        val journal = RestJournal(setup, emptyList(), false)
        val view = journal.replay()
        storage.save(encode(id, journal))
        return view
    }

    fun read(id: CampaignId): RestView = decode(requireNotNull(storage.load(id))).replay()

    fun choose(id: CampaignId, revision: Long, actor: ActorId, decision: RestDecision): RestView = storage.transaction { tx ->
        val journal = decode(requireNotNull(tx.load(id)))
        require(!journal.closed && revision == journal.revision())
        val rest = journal.replay().rest
        require(rest.owner == actor)
        val next = when (decision) {
            is RestDecision.Spend -> {
                val roll = rest.spend(actor, decision.sides, dice).spend
                journal.copy(spent = journal.spent + ThrownFace(roll.sides.value, roll.face))
            }
            RestDecision.Finish -> journal.copy(closed = true)
        }
        val view = next.replay()
        tx.save(encode(id, next), revision)
        view
    }

    private fun encode(id: CampaignId, journal: RestJournal) =
        CampaignSave(id, 1, format, pin, journal.revision(), trialJson.writeValueAsString(journal))

    private fun decode(save: CampaignSave): RestJournal {
        require(save.engineVersion == format && save.saveSchemaVersion == 1 && save.pin == pin)
        val journal = trialJson.readValue(save.payload, RestJournal::class.java)
        require(save.stateVersion == journal.revision())
        return journal
    }
}
