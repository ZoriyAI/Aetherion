package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.net.URI

internal class KnowledgeApiTest {
    @Test fun fixedDndIndexReturnsOnlyCandidatesInInputOrder() {
        val urls = mutableListOf<URI>()
        val api = KnowledgeApi { uri ->
            urls += uri
            reply(
                uri,
                """{"count":2,"results":[{"index":"wolf","url":"/api/2024/monsters/wolf"},{"index":"aboleth","url":"/api/2024/monsters/aboleth"}]}""",
            )
        }
        assertEquals(
            listOf("monster:aboleth", "monster:wolf"),
            api.lookup(
                "DND5E_API",
                "MONSTERS",
                listOf("monster:aboleth", "monster:missing", "monster:wolf"),
            ),
        )
        assertEquals(listOf(URI("https://www.dnd5eapi.co/api/2024/monsters")), urls)
    }

    @Test fun open5eUsesDocumentQualifiedKeysAndOnlyWeaponMappingForEquipment() {
        val api = KnowledgeApi { uri ->
            assertEquals("https://api.open5e.com/v2/weapons/?document__key__in=srd-2024&fields=key%2Cdocument&limit=1000", uri.toString())
            reply(uri, openIndex())
        }
        assertEquals(
            listOf("weapon:dagger"),
            api.lookup(
                "OPEN5E",
                "EQUIPMENT",
                listOf("armor:dagger", "weapon:dagger", "gear:dagger"),
            ),
        )
    }

    @Test fun wrongDocumentWrongEditionAndUnqualifiedKeyRejectEntireIndex() {
        for (json in listOf(
            openIndex().replace("\"key\":\"srd-2024\"", "\"key\":\"srd-2014\""),
            openIndex().replace("5e-2024", "5e-2014"),
            openIndex().replace("Document 5.2", "Document 5.1"),
            openIndex().replace("srd-2024_dagger", "dagger"),
        )) {
            assertThrows(IllegalStateException::class.java) {
                KnowledgeApi { reply(it, json) }.lookup("OPEN5E", "EQUIPMENT", listOf("weapon:dagger"))
            }
        }
    }

    @Test fun malformedIncompleteDuplicateAndWrongResourceIndicesReject() {
        val base = """{"count":1,"results":[{"index":"wolf","url":"/api/2024/monsters/wolf"}]}"""
        for (json in listOf(
            base.replace("\"count\":1", "\"count\":2"),
            base.replace("\"count\":1", "\"count\":true"),
            base.replace("/api/2024/", "/api/2014/"),
            base.replace("\"index\":\"wolf\"", "\"index\":\"../wolf\""),
            "[]",
        )) {
            assertThrows(IllegalStateException::class.java) {
                KnowledgeApi { reply(it, json) }.lookup("DND5E_API", "MONSTERS", listOf("monster:wolf"))
            }
        }
        for (json in listOf(base.replace("\"count\":1", "\"count\":1,\"count\":1"), "$base {}")) {
            assertThrows(Exception::class.java) {
                KnowledgeApi { reply(it, json) }.lookup("DND5E_API", "MONSTERS", listOf("monster:wolf"))
            }
        }
    }

    @Test fun responseBoundaryRejectsRedirectWrongHostTypeEncodingAndByteOverflow() {
        val empty = """{"count":0,"results":[]}"""
        for (transform in listOf<(KnowledgeApiResponse) -> KnowledgeApiResponse>(
            { it.copy(status = 302) },
            { it.copy(uri = URI("https://example.org/")) },
            { it.copy(contentType = "text/html") },
            { it.copy(contentEncoding = "gzip") },
            { it.copy(body = ByteArray(KnowledgeApiHttp.MAX_BYTES + 1)) },
        )) {
            assertThrows(IllegalStateException::class.java) {
                KnowledgeApi { transform(reply(it, empty)) }.lookup("DND5E_API", "MONSTERS", listOf("monster:wolf"))
            }
        }
    }

    @Test fun invalidProviderDomainAndCandidatesNeverCallTransport() {
        val api = KnowledgeApi { error("NETWORK_MUST_NOT_RUN") }
        for ((provider, domain, candidates) in listOf(
            Triple("https://example.org", "MONSTERS", listOf("monster:wolf")),
            Triple("DND5E_API", "CAMPAIGNS", listOf("monster:wolf")),
            Triple("DND5E_API", "MONSTERS", listOf("player:private")),
            Triple("DND5E_API", "MONSTERS", listOf("monster:../../private")),
        )) {
            assertThrows(IllegalArgumentException::class.java) { api.lookup(provider, domain, candidates) }
        }
        assertEquals(emptyList<String>(), api.lookup("OPEN5E", "SPELLS", emptyList()))
    }

    private fun reply(uri: URI, json: String) = KnowledgeApiResponse(uri, 200, "application/json; charset=utf-8", json.toByteArray())
    private fun openIndex() =
        """{"count":1,"results":[{"key":"srd-2024_dagger","document":{"key":"srd-2024","name":"System Reference Document 5.2","gamesystem":{"key":"5e-2024"}}}]}"""
}
