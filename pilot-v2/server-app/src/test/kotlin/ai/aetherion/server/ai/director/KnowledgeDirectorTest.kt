package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

internal class KnowledgeDirectorTest : CombatFixture() {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    private val question = """{"current":{"kind":"QUESTION","words":"Как работает Истощение в бою?"},"world":"PRIVATE_NOISE"}"""

    @Test
    fun disabledLeavesEveryRoleByteIdenticalAndDoesNotRequireCatalogDiscovery() {
        val inputs = mutableListOf<Pair<StoryRole, String>>()
        val director = KnowledgeDirector(
            StoryPort { role, body ->
                inputs += role to body
                "ok"
            },
            catalog,
            file,
            RoleKnowledgeConfig(),
        )
        StoryRole.entries.forEach { assertEquals("ok", director.propose(it, question)) }
        assertEquals(StoryRole.entries.map { it to question }, inputs)
    }

    @Test
    fun answerUsesOnlySelectedArticleAndCannotRecreateTheSceneOrInventResources() {
        val select = StoryPort { _, body ->
            assertFalse(body.contains("PRIVATE_NOISE"))
            val offered = trialJson.readTree(body).required("articleKeys").map { it.textValue() }
            assertEquals(listOf("EXHAUSTION", "CLARIFY"), offered)
            """{"kind":"ANSWER","reply":"EXHAUSTION","development":""}"""
        }
        val director = KnowledgeDirector(select, catalog, file, RoleKnowledgeConfig(gm = true))
        val result = trialJson.readTree(director.propose(StoryRole.GM, question))
        assertTrue(result.path("reply").textValue().contains("5 футов"))
        assertTrue(result.path("reply").textValue().contains("Справочник правил 5.2.1, с. 181"))
        assertEquals("", result.path("development").textValue())
    }

    @Test
    fun aClarificationRetainsOneVerifiedLeadAndRepeatedDraftTextIsRejected() {
        val model = StoryPort { _, _ -> """{"kind":"ANSWER","reply":"CLARIFY","development":""}""" }
        val director = KnowledgeDirector(model, catalog, file, RoleKnowledgeConfig(gm = true))
        val reply = trialJson.readTree(director.propose(StoryRole.GM, question)).required("reply").asText()
        assertTrue("Уточните" in reply && "5 футов" in reply)
        val draft = trialJson.createObjectNode().put("opening", "Ветер вдруг ВДРУГ вдруг вдруг вдруг вдруг замер.")
        assertThrows(InvalidCampaignDraft::class.java) { draftText(draft, "opening", 600) }
        draftText(draft.put("opening", "Тише, тише, вдруг ветер замер."), "opening", 600)
    }

    @Test
    fun guessedIdFreeFormOrNewsCannotBypassSelection() {
        for (response in listOf("ANSWER:REST_LONG", "ANSWER:трачу ячейку", "NEWS_OPENING:EXHAUSTION")) {
            val (kind, reply) = response.split(':')
            val model = StoryPort { _, _ -> """{"kind":"$kind","reply":"$reply","development":""}""" }
            val director = KnowledgeDirector(model, catalog, file, RoleKnowledgeConfig(gm = true))
            assertThrows(StorageFailure.Unavailable::class.java) { director.propose(StoryRole.GM, question) }
        }
    }

    @Test
    fun privateTextRepairDoesNotReopenRuleOrSourceSelection() {
        val inputs = mutableListOf<String>()
        val model = StoryPort { _, body ->
            inputs += body
            "answer"
        }
        val director = KnowledgeDirector(model, catalog, file, RoleKnowledgeConfig(gm = true))
        val repair = question.replaceFirst("{", """{"answerOnly":true,""")
        assertEquals("answer", director.propose(StoryRole.GM, repair))
        assertEquals(listOf(repair), inputs)
    }

    @Test
    fun contextualQuestionsAndStatementsRetainTheirNormalRouting() {
        val model = StoryPort { _, body ->
            val scene = trialJson.readTree(body)
            assertFalse(scene.has("articleKeys"))
            assertTrue(scene.has("world"))
            "ok"
        }
        val director = KnowledgeDirector(model, catalog, file, RoleKnowledgeConfig(gm = true))
        for (words in listOf("Кто в этом месте помнит Истощение?", "Как работает паром?", "Как работает слово?")) {
            assertEquals("ok", director.propose(StoryRole.GM, question.replace("Как работает Истощение в бою?", words)))
        }
        assertEquals("ok", director.propose(StoryRole.GM, question.replace("QUESTION", "FREE")))
    }

    @Test
    fun rulesRespondToCurrentSituationWithoutMiningPrivatePastOrHistory() {
        val roles = listOf(
            Triple(StoryRole.TACTIC, """{"battle":{"legal":["RETREAT:p2","STAND"]}}""", "OPPORTUNITY"),
            Triple(StoryRole.TACTIC, """{"influence":{}}""", "INFLUENCE"),
            Triple(StoryRole.ARCHITECT, """{"localPassage":true}""", "TRAVEL"),
            Triple(StoryRole.ARCHITECT, """{"serviceInquiry":true}""", "HIRE"),
            Triple(StoryRole.CHECK, """{"recent":"Petrified","current":{"words":"Проверяю следы."}}""", "SEARCH"),
            Triple(StoryRole.ACTIVITY, """{"current":"Устраиваю короткий отдых"}""", "REST_SHORT"),
        )
        for ((role, input, expected) in roles) {
            val cards = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(DirectorRules.brief(role, trialJson.readTree(input)))
            val ids = cards.required("cards").map { it.path("id").asText() }
            assertTrue(expected in ids && "PETRIFIED" !in ids && ids.size <= 5, ids.toString())
        }
    }

    @Test
    fun profileIsStrictAndFallbackCannotSilentlyGrantNetworkOrOperatorAccess() {
        val example = file.parent.parent.resolve("examples/knowledge-both.json")
        val config = Files.readString(example)
        assertEquals(RoleKnowledgeConfig(true, true), RoleKnowledgeConfig.load(example.toString()))
        val invalid = listOf(
            config + "{}",
            config.replace("true", "1"),
            config.replace("gm", "unknown"),
            config.replace("true,", "true,\"gm\":true,"),
            config.replace("1,", "2,"),
            "{}",
        )
        for (data in invalid) {
            val location = Files.createTempFile("knowledge-invalid-", ".json")
            Files.writeString(location, data)
            assertEquals(RoleKnowledgeConfig(), RoleKnowledgeConfig.load(location.toString()))
        }
        assertEquals(RoleKnowledgeConfig(), RoleKnowledgeConfig.load("relative.json"))
        assertEquals(RoleKnowledgeConfig(), RoleKnowledgeConfig.load(null))
    }
}
