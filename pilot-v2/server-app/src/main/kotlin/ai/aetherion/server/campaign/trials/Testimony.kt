package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.TurnId
import java.math.BigDecimal
import java.math.BigDecimal.ONE

/** Trusted configuration. An identical word or a fact about another place cannot unlock a contact. */
@JvmRecord
internal data class EvidenceKey(val scope: String, val source: String, val fact: String) {
    init {
        EntityId(scope)
        EntityId(source)
        FactKey(fact)
    }
}

@JvmRecord
internal data class Contact(
    val key: String,
    val from: String,
    val to: String,
    val accuracyPermille: Int,
    val opens: EvidenceKey?,
    val closes: EvidenceKey?,
) {
    init {
        EntityId(key)
        require(from != to && accuracyPermille in 0..1000)
        require(opens == null || opens != closes)
    }

    fun active(facts: Set<EvidenceKey>) = accuracyPermille > 0 && (opens == null || opens in facts) && closes !in facts
    fun accuracy(): BigDecimal = BigDecimal.valueOf(accuracyPermille.toLong(), 3)
}

@JvmRecord
internal data class ContactBook(val actors: List<String>, val links: List<Contact>) {
    init {
        require(actors.size in 1..256 && actors.distinct().size == actors.size)
        actors.forEach { ActorId(it) }
        require(links.size <= 512 && links.distinctBy { it.key }.size == links.size)
        require(links.all { it.from in actors && it.to in actors })
    }

    fun checkRoots(draft: TableDraft) {
        require(draft.heroes.all { it.seat in actors })
        require(links.none { it.opens?.fact in draft.rejected || it.closes?.fact in draft.rejected })
    }
}

internal enum class ChainMode { FEWEST, MOST_RELIABLE }

/** The curve is an estimate for independent transmissions. It cannot create knowledge. */
internal fun ContactBook.path(from: ActorId, to: ActorId, mode: ChainMode, facts: Set<EvidenceKey>): List<Contact>? {
    val edges = links.filter { it.active(facts) }.map { Arc(it.key, ActorId(it.from), ActorId(it.to), it) }
    val graph = DirectedPaths(actors.map(::ActorId).toSet(), edges)
    return when (mode) {
        ChainMode.FEWEST -> graph.fewest(from, to)
        ChainMode.MOST_RELIABLE -> graph.best(from, to) { risk, link -> ONE - (ONE - risk) * link.accuracy() }
    }
}

/** Only the referee may supply an actual conversation. The account can differ from the event. */
@JvmRecord
internal data class MessageHop(val turn: String, val origin: String, val link: String, val account: String) {
    init {
        TurnId(turn)
        TurnId(origin)
        EntityId(link)
        require(account.isNotBlank() && account.length <= 512 && account.none(Char::isISOControl))
    }
}

@JvmRecord
internal data class Delivery(val afterEvents: Int, val hop: MessageHop)

@JvmRecord
internal data class HeardAccount(val speaker: String, val account: String)

@JvmRecord
internal data class LinkedScene(val scene: TrialRecord, val network: ContactBook, val deliveries: List<Delivery>) {
    fun validate() {
        network.checkRoots(scene.draft)
        require(scene.events.all { network.actors.containsAll(it.witnesses) })
        val turns = scene.events.mapTo(mutableSetOf()) { it.turn }
        val informed = mutableMapOf<String, MutableSet<String>>()
        val contacts = network.links.associateBy { it.key }
        val facts = mutableSetOf<EvidenceKey>()
        var cursor = 0
        for (entry in deliveries) {
            require(entry.afterEvents in cursor..scene.events.size)
            while (cursor < entry.afterEvents) {
                val event = scene.events[cursor++]
                facts.add(event.key())
                informed[event.turn] = (event.witnesses + event.actor).toMutableSet()
            }
            val hop = entry.hop
            require(turns.add(hop.turn))
            val channel = requireNotNull(contacts[hop.link])
            val know = requireNotNull(informed[hop.origin])
            require(channel.active(facts) && channel.from in know && know.add(channel.to))
        }
    }

    fun heard(actor: ActorId): List<HeardAccount> {
        val incoming = network.links.filter { it.to == actor.raw }.associateBy { it.key }
        return deliveries.mapNotNull { entry ->
            incoming[entry.hop.link]?.let { HeardAccount(it.from, entry.hop.account) }
        }
    }

    fun plan(origin: TurnId, from: ActorId, to: ActorId, mode: ChainMode): List<Contact>? {
        val event = scene.events.single { it.turn == origin.raw }
        val informed = (event.witnesses + event.actor).toMutableSet()
        val contacts = network.links.associateBy { it.key }
        deliveries.filter { it.hop.origin == origin.raw }.forEach { informed.add(contacts.getValue(it.hop.link).to) }
        require(from.raw in informed)
        if (to.raw in informed) return emptyList()
        val available = network.copy(links = network.links.filter { it.to !in informed })
        return available.path(from, to, mode, scene.events.mapTo(mutableSetOf()) { it.key() })
    }
}

private fun ReviewedOutcome.key() = EvidenceKey(scope, source, fact)
