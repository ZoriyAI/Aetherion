package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.DieSides
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HitDieSpend
import ai.aetherion.rules.LongRest
import ai.aetherion.rules.LongRestActivity
import ai.aetherion.rules.LongRestInterruption
import ai.aetherion.rules.LongRestRecovery
import ai.aetherion.rules.RestMinute
import ai.aetherion.rules.RestMinutes

internal data class LongRestReadback(val revision: Long, val rest: LongRest, val last: HitDieSpend?)

/** A trusted diagnostic command journal; stale writes and replay never consume new randomness. */
internal class LongRestTrial(private val storage: CampaignStoragePort, private val pin: CampaignCatalogPin, private val dice: DicePort) {
    private val format = "long-rest-1"

    fun start(id: CampaignId, setup: LongRestSetup): LongRestReadback {
        val journal = LongRestJournal(setup, emptyList())
        val view = replay(journal)
        storage.save(encode(id, journal))
        return view
    }

    fun read(id: CampaignId): LongRestReadback = replay(decode(requireNotNull(storage.load(id))))

    fun choose(id: CampaignId, revision: Long, actor: ActorId, order: LongRestOrder): LongRestReadback = storage.transaction { tx ->
        val journal = decode(requireNotNull(tx.load(id)))
        require(journal.decisions.size.toLong() == revision)
        val current = replay(journal)
        val rolls = mutableListOf<ThrownFace>()
        val source = DicePort { die -> dice.roll(die).also { rolls.add(ThrownFace(die.value, it)) } }
        resolve(current.rest, actor, order, source)
        val next = journal.copy(decisions = journal.decisions + LongRestDecision(actor.raw, order, rolls.toList()))
        val view = replay(next)
        tx.save(encode(id, next), revision)
        view
    }

    private fun replay(journal: LongRestJournal): LongRestReadback {
        var rest = journal.setup.start()
        var last: HitDieSpend? = null
        for (decision in journal.decisions) {
            val rolls = decision.rolls.iterator()
            val source = DicePort { die ->
                val face = rolls.next()
                require(face.sides == die.value)
                face.result
            }
            val step = resolve(rest, ActorId(decision.actor), decision.order, source)
            rest = step.first
            last = step.second ?: last
            require(!rolls.hasNext())
        }
        return LongRestReadback(journal.decisions.size.toLong(), rest, last)
    }

    private fun resolve(rest: LongRest, actor: ActorId, order: LongRestOrder, source: DicePort): Pair<LongRest, HitDieSpend?> {
        val next = when (order.choice) {
            LongRestChoice.SLEEP -> rest.advance(actor, LongRestActivity.SLEEP, RestMinutes(Math.toIntExact(order.value)))
            LongRestChoice.LIGHT -> rest.advance(actor, LongRestActivity.LIGHT_ACTIVITY, RestMinutes(Math.toIntExact(order.value)))
            LongRestChoice.INITIATIVE, LongRestChoice.NON_CANTRIP, LongRestChoice.DAMAGE, LongRestChoice.EXERTION ->
                rest.interrupt(actor, order.choice.interruption(), RestMinute(order.value))
            LongRestChoice.SPEND -> {
                val step = rest.spend(actor, DieSides(Math.toIntExact(order.value)), source)
                return step.rest to step.spend
            }
            LongRestChoice.RESUME -> rest.resume(actor, RestMinute(order.value))
            LongRestChoice.FINISH -> finish(rest, actor, order)
        }
        return next to null
    }

    private fun finish(rest: LongRest, actor: ActorId, order: LongRestOrder): LongRest {
        val eligible = if (order.recoverExhaustion) rest.combatant.instancesOf(Condition.EXHAUSTION) else emptySet()
        return rest.finish(actor, RestMinute(order.value), LongRestRecovery(eligible)).rest
    }

    private fun encode(id: CampaignId, journal: LongRestJournal) =
        CampaignSave(id, 1, format, pin, journal.decisions.size.toLong(), trialJson.writeValueAsString(journal))

    private fun decode(save: CampaignSave): LongRestJournal {
        require(save.engineVersion == format && save.saveSchemaVersion == 1 && save.pin == pin)
        val journal = trialJson.readValue(save.payload, LongRestJournal::class.java)
        require(save.stateVersion == journal.decisions.size.toLong())
        return journal
    }
}

private fun LongRestChoice.interruption(): LongRestInterruption = when (this) {
    LongRestChoice.INITIATIVE -> LongRestInterruption.INITIATIVE
    LongRestChoice.NON_CANTRIP -> LongRestInterruption.NON_CANTRIP
    LongRestChoice.DAMAGE -> LongRestInterruption.DAMAGE
    LongRestChoice.EXERTION -> LongRestInterruption.HOUR_OF_EXERTION
    else -> throw IllegalArgumentException()
}
