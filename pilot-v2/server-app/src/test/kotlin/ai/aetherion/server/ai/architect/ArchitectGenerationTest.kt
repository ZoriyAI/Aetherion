package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path

internal class ArchitectGenerationTest : CampaignRuntimeFixture() {
    private val good = trialJson.writeValueAsString(
        Setting("Мыс", "Сава", "Найти карту неизвестного острова", "Ветер", "Спасти лодку", "Посетить сад"),
    )
    private val log get() = directory.resolve("architect-attempts.jsonl")
    private val create get() = cmd(CampaignVerb.CREATE, group)

    private fun generate(command: CampaignCommand, model: StoryPort) {
        val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(path, expectedCatalogHash()).use { catalog ->
            useStore {
                val audit = architectJournal(directory, command, it.gameId(base))
                TurnDispatcher(it, pin, model, catalog, DicePort { error("Unexpected dice") }, audit = audit).dispatch(base, command)
            }
        }
    }

    @Test
    fun copiedPersonalGoalsRequireOneCorrectionAndAllowDifferentInterestsInTheSameWork() {
        val draft = trialJson.readTree(good).deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>()
            .put("secondPerson", "Лина").put("secondNeed", "Найти карту ради награды")
            .put("thirdPerson", "Рен").put("thirdNeed", "НАЙТИ   КАРТУ ради награды!")
        val model = StoryPort { _, context ->
            val error = trialJson.readTree(context).path("validationError")
            if (!error.isMissingNode) {
                assertEquals("DUPLICATE_RESIDENT_NEED", error.asText())
                draft.put("thirdNeed", "Найти карту, чтобы предупредить моряков")
            }
            draft.toString()
        }
        generate(create, model)
        generate(create, model)
        assertEquals(listOf("REQUESTED", "REGENERATE", "REQUESTED", "VALIDATED"), statuses())
        assertFalse("ради награды" in Files.readString(log))
        useStore { assertEquals(1, it.history(base, 0L, Long.MAX_VALUE).size) }
        draft.put("secondNeed", "Найти карту неизвестного острова…")
        val error = assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(group, draft.toString()) }
        assertEquals("DUPLICATE_RESIDENT_NEED", error.reason)
    }

    @Test
    fun worldCannotInventPricesButCanPreserveAnAmountFromThePremise() {
        val priced = good.replace("Спасти лодку", "Купить меч за 300 золотых, чтобы вернуть долг.")
        val safe = good.replace("Спасти лодку", "Вернуть две серебряные чаши")
        val model = StoryPort { _, context ->
            if (trialJson.readTree(context).has("validationError")) safe else priced
        }
        generate(create, model)
        assertEquals(listOf("REQUESTED", "REGENERATE", "REQUESTED", "VALIDATED"), statuses())
        assertTrue("UNSUPPORTED_PRICE" in Files.readString(log))
        assertFalse("300" in Files.readAllLines(log).map { trialJson.readTree(it).path("reason").asText() }.joinToString())
        val explicit = group.copy(premise = "Герой задолжал 300 золотых.")
        assertEquals("Купить меч за 300 золотых, чтобы вернуть долг.", parseCampaignDraft(explicit, priced).base.story.world.central)
    }

    @Test
    fun speechAndReturnDiagnosticsAreLazyAndContainNoPlayerWords() {
        for (verb in listOf(CampaignVerb.SPEAK, CampaignVerb.CONFIRM)) {
            val command = cmd(verb, mapOf("words" to "личные сведения"))
            val journal = architectJournal(directory, command, null)
            journal.record(1, DraftStatus.REQUESTED, null)
            journal.record(1, DraftStatus.REGENERATE, "PROVIDER_CONFLICT")
            assertFalse("личные сведения" in Files.readString(log))
            assertEquals(verb.name, trialJson.readTree(Files.readAllLines(log).last()).path("verb").textValue())
        }
        assertEquals(4, statuses().size)
    }

    private fun statuses() = Files.readAllLines(log).map { trialJson.readTree(it).path("status").textValue() }

    @Test
    fun correctionPreservesThePremiseAndCommitsOnlyTheRevalidatedProposalOnce() {
        val contexts = mutableListOf<String>()
        val model = StoryPort { role, context ->
            assertEquals(StoryRole.ARCHITECT, role)
            contexts += context
            if (contexts.size == 1) """{"place":"PRIVATE_INVALID_TEXT"}""" else good
        }
        generate(create, model)
        generate(create, model)
        assertEquals(2, contexts.size)
        assertEquals("MISSING_FIELD:person", trialJson.readTree(contexts.last()).path("validationError").asText())
        assertTrue(contexts.all { trialJson.readTree(it).path("premise").asText() == group.premise })
        assertFalse("PRIVATE_INVALID_TEXT" in contexts.last())
        assertEquals(listOf("REQUESTED", "REGENERATE", "REQUESTED", "VALIDATED"), statuses())
        val journal = Files.readString(log)
        listOf(group.premise, "PRIVATE_INVALID_TEXT", "Сава", "Найти карту").forEach { assertFalse(it in journal) }
        useStore { assertEquals(1, it.history(base, 0L, Long.MAX_VALUE).size) }
    }

    @Test
    fun secondFailureCannotAdvanceWorldAndUnknownKeysCannotEnterLogs() {
        val invalid = StoryPort { _, _ -> """{"secretKey":"secretValue"}""" }
        assertThrows(StorageFailure.Unavailable::class.java) { generate(create, invalid) }
        assertEquals(listOf("REQUESTED", "REGENERATE", "REQUESTED", "EXHAUSTED"), statuses())
        assertFalse("secret" in Files.readString(log))
        useStore { assertNull(it.load(base)) }
        generate(create, StoryPort { _, _ -> good })
        val edit = CampaignCommand("b".repeat(32), 1, "p1", CampaignVerb.EDIT, trialJson.readTree("""{"premise":"Другой мир"}"""))
        assertThrows(StorageFailure.Unavailable::class.java) { generate(edit, invalid) }
        val event = trialJson.readTree(Files.readAllLines(log).last())
        assertEquals("EXHAUSTED", event.path("status").asText())
        assertEquals(edit.operation, event.path("operation").asText())
        assertEquals(2, event.path("attempt").asInt())
        useStore {
            assertEquals(it.gameId(base), event.path("gameId").asText())
            assertEquals(1L, it.load(base)?.stateVersion)
        }
    }

    @Test
    fun providerFailureDoesNotGenerateAgainOrLogExceptionText() {
        val offline = StoryPort { _, _ -> throw StorageFailure.Unavailable("PRIVATE", IOException("PRIVATE")) }
        assertThrows(StorageFailure.Unavailable::class.java) { generate(create, offline) }
        assertEquals(listOf("REQUESTED", "UNAVAILABLE"), statuses())
        assertFalse("PRIVATE" in Files.readString(log))
        useStore { assertNull(it.load(base)) }
    }

    @Test
    fun journalFailureStopsBeforeModelAndSave() {
        Files.createDirectory(log)
        assertThrows(IOException::class.java) { generate(create, StoryPort { _, _ -> error("unexpected model call") }) }
        useStore { assertNull(it.load(base)) }
    }
}
