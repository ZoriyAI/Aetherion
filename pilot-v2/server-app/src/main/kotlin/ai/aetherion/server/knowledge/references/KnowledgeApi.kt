package ai.aetherion.server

import java.net.URI
import java.util.concurrent.TimeUnit

/** Fixed public index evidence only. Candidates are never included in a request. */
internal class KnowledgeApi(private val fetch: (URI) -> KnowledgeApiResponse = KnowledgeApiHttp::fetch) {
    fun lookup(provider: String, domain: String, candidates: List<String>): List<String> {
        require(candidates.size <= 2000) { "KNOWLEDGE_CANDIDATE_LIMIT" }
        val opened = openProvider(provider)
        val endpoint = endpoint(domain, opened)
        require(candidates.all { validCandidate(it, domain) }) { "KNOWLEDGE_CANDIDATE" }
        if (candidates.isEmpty()) return emptyList()
        val uri = uri(endpoint, opened)
        val started = System.nanoTime()
        val keys = KnowledgeApiIndex.keys(fetch(uri), uri, opened, endpoint)
        check(System.nanoTime() - started <= TimeUnit.SECONDS.toNanos(3)) { "KNOWLEDGE_DEADLINE" }
        return candidates.filter { canMap(it, domain, opened) && it.substringAfter(':') in keys }
    }

    private fun openProvider(provider: String): Boolean = when (provider) {
        "DND5E_API" -> false
        "OPEN5E" -> true
        else -> throw IllegalArgumentException("KNOWLEDGE_PROVIDER")
    }

    private fun endpoint(domain: String, opened: Boolean): String = when (domain) {
        "MONSTERS" -> if (opened) "creatures" else "monsters"
        "SPELLS" -> "spells"
        "EQUIPMENT" -> if (opened) "weapons" else "equipment"
        else -> throw IllegalArgumentException("KNOWLEDGE_DOMAIN")
    }

    private fun uri(endpoint: String, opened: Boolean): URI = URI.create(
        if (opened) {
            "https://api.open5e.com/v2/$endpoint/?document__key__in=srd-2024&fields=key%2Cdocument&limit=1000"
        } else {
            "https://www.dnd5eapi.co/api/2024/$endpoint"
        },
    )

    private fun canMap(id: String, domain: String, opened: Boolean): Boolean = !opened || domain != "EQUIPMENT" || id.startsWith("weapon:")

    private fun validCandidate(id: String, domain: String): Boolean {
        val prefix = id.substringBefore(':')
        return ':' in id &&
            KnowledgeApiIndex.validSlug(id.substringAfter(':')) &&
            when (domain) {
                "MONSTERS" -> prefix == "monster"
                "SPELLS" -> prefix == "spell"
                "EQUIPMENT" -> prefix in setOf("weapon", "armor", "gear")
                else -> false
            }
    }
}
