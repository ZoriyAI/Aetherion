package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.TurnId
import java.math.BigDecimal

@JvmRecord
internal data class Observation(val actor: String, val fact: String)

@JvmRecord
internal data class PersonalJournal(
    val revision: Long,
    val hero: TrialHero?,
    val premise: String?,
    val opening: List<String>,
    val witnessed: List<Observation>,
    val heard: List<HeardAccount>,
    val goals: List<String>,
    val promises: List<String>,
)

/** Referee console only. A chain is a private planning aid. It is never embedded in a player's journal. */
internal fun testimonyConsole(trial: SituationTrial, id: CampaignId, args: Array<String>) {
    when (args[4]) {
        "journal" -> {
            require(args.size == 6)
            val journal = trial.read(id).journal(ActorId(args[5]))
            println(trialJson.writeValueAsString(journal))
        }
        "tell" -> {
            require(args.size == 7)
            trial.relay(id, args[5].toLong(), trialInput<MessageHop>(args[6]))
            println(trial.read(id).version)
        }
        "chain" -> {
            require(args.size == 9)
            val scene = requireNotNull(trial.read(id).linked)
            val path = scene.plan(TurnId(args[5]), ActorId(args[6]), ActorId(args[7]), ChainMode.valueOf(args[8]))
            val estimate = path?.fold(BigDecimal.ONE) { acc, edge -> acc * edge.accuracy() }
            println(trialJson.writeValueAsString(mapOf("links" to path?.map { it.key }, "reliability" to estimate)))
        }
        else -> error("Unknown testimony operation")
    }
}
