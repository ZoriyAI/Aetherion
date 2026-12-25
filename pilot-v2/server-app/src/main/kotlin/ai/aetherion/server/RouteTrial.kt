package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.PassageProgress

internal data class RouteReadback(val revision: Long, val progress: PassageProgress)

/** Internal adjudication only. A seat is authorized by the caller. Never serialize a readback to a browser. */
internal class RouteTrial(
    private val storage: CampaignStoragePort,
    private val pin: CampaignCatalogPin,
    private val engine: (DicePort) -> CombatEngine,
    private val dice: DicePort,
) {
    private val format = "passage-trial-1"

    fun start(id: CampaignId, route: RouteRecord): RouteReadback {
        val journal = RouteJournal(route, emptyList())
        val initial = replay(journal)
        storage.save(encode(id, journal))
        return initial
    }

    fun read(id: CampaignId): RouteReadback = replay(decode(requireNotNull(storage.load(id))))

    fun decide(id: CampaignId, revision: Long, actor: ActorId, choice: RouteChoice): RouteReadback = storage.transaction { tx ->
        val journal = decode(requireNotNull(tx.load(id)))
        require(revision == journal.decisions.size.toLong())
        val current = replay(journal)
        val rolls = mutableListOf<ThrownFace>()
        val live = DicePort { die -> dice.roll(die).also { rolls.add(ThrownFace(die.value, it)) } }
        val after = resolve(journal.route, current.progress, actor, choice, live)
        val decision = RouteDecision(actor.raw, choice, rolls.toList())
        val appended = journal.copy(decisions = journal.decisions + decision)
        tx.save(encode(id, appended), revision)
        RouteReadback(revision + 1, after)
    }

    private fun resolve(
        route: RouteRecord,
        current: PassageProgress,
        actor: ActorId,
        choice: RouteChoice,
        source: DicePort,
    ): PassageProgress {
        require(current.waitingFor == actor)
        val resolver = PassageEngine(engine(source))
        val version = current.state.version
        return if (choice == RouteChoice.CONCENTRATION_SAVE) {
            val bonus = route.roster.single { it.key == actor.raw }.saveBonus
            resolver.concentration(current, actor, version, bonus)
        } else {
            resolver.answer(current, actor, version, choice == RouteChoice.ACCEPT)
        }
    }

    private fun replay(journal: RouteJournal): RouteReadback {
        val motion = PassageEngine(engine(DicePort { error("Unexpected roll before a choice") }))
        var progress = motion.begin(journal.route.state(), journal.route.order())
        for (decision in journal.decisions) {
            val rolls = decision.rolls.iterator()
            val replay = DicePort { die ->
                val face = rolls.next()
                require(face.sides == die.value)
                face.result
            }
            progress = resolve(journal.route, progress, ActorId(decision.owner), decision.choice, replay)
            require(!rolls.hasNext())
        }
        return RouteReadback(journal.decisions.size.toLong(), progress)
    }

    private fun encode(id: CampaignId, journal: RouteJournal) =
        CampaignSave(id, 1, format, pin, journal.decisions.size.toLong(), trialJson.writeValueAsString(journal))

    private fun decode(save: CampaignSave): RouteJournal {
        require(save.engineVersion == format && save.saveSchemaVersion == 1 && save.pin == pin)
        val journal = trialJson.readValue(save.payload, RouteJournal::class.java)
        require(save.stateVersion == journal.decisions.size.toLong())
        return journal
    }
}
