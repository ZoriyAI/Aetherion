package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

/** Exercises the opening roster at the command, journal and durable campaign boundaries. */
internal class OpeningRosterIntegrationTest : OpeningRosterFixture() {
    @Test
    fun correctionReusesOneRosterAndReceiptReplayDoesNotCallEitherProvider() {
        val next = StoryPort { role, context ->
            checkDraftContext(role, context)
            if (drafts.size == 1) draft(extra = true) else draft()
        }
        val create = cmd(CampaignVerb.CREATE, company)
        val created = dispatch(create, next)
        assertEquals(created, dispatch(create, next))
        assertEquals(1, queries.size)
        assertEquals(premise, queries.single().path("premise").asText())
        assertFalse(queries.single().has("existingPeople"))
        assertEquals(2, drafts.size)
        assertFalse(queries.single().has("openingVariation"))
        assertEquals(drafts.first().required("openingVariation"), drafts.last().required("openingVariation"))
        assertFalse(created.toString().contains("openingVariation"))
        assertFalse(drafts.first().has("validationError"))
        assertEquals("OPENING_ROSTER_MISMATCH", drafts.last().path("validationError").asText())
        assertEquals(listOf("REQUESTED", "REGENERATE", "REQUESTED", "VALIDATED"), statuses())
        assertEquals(listOf("Сава", "Лина"), people(created).map { it.path("person").asText() })
        assertEquals(listOf("Мастер", "Мастер"), people(created).map { it.path("role").asText() })
        useStore {
            val saved = requireNotNull(it.load(base))
            assertEquals(1L, saved.stateVersion)
            assertEquals(1, it.history(base, 0L, Long.MAX_VALUE).size)
            assertFalse(saved.payload.contains("openingVariation"))
            assertEquals(listOf(ResidentKey.OPENING, ResidentKey.SECOND), CampaignDelta.decodeCurrent(saved.payload).residents.keys())
        }
    }

    @Test
    fun twoRosterMismatchesLeaveNoCampaignOrHistoryAndJournalOnlyTheSafeCode() {
        val next = StoryPort { role, context ->
            checkDraftContext(role, context)
            draft(extra = true)
        }
        assertThrows(StorageFailure.Unavailable::class.java) { dispatch(cmd(CampaignVerb.CREATE, company), next) }
        assertEquals(1, queries.size)
        assertEquals(2, drafts.size)
        assertEquals(listOf("REQUESTED", "REGENERATE", "REQUESTED", "EXHAUSTED"), statuses())
        val events = Files.readAllLines(log).map(trialJson::readTree)
        val reasons = events.filter { it.hasNonNull("reason") }.map { it.path("reason").asText() }
        assertEquals(listOf("OPENING_ROSTER_MISMATCH", "OPENING_ROSTER_MISMATCH"), reasons)
        val journal = Files.readString(log)
        listOf(premise, "Сава", "Лина", "Рен", "Мастер", "Сохранить лодку").forEach { assertFalse(it in journal) }
        useStore {
            assertNull(it.load(base))
            assertTrue(it.history(base, 0L, Long.MAX_VALUE).isEmpty())
        }
    }

    @Test
    fun editSuppliesOnlyExistingNamesAndRolesAndUndoRestoresTheOriginalRosterAfterReopen() {
        val next = StoryPort { role, context ->
            checkDraftContext(role, context)
            if (drafts.last().has("editingDraft")) draft(first = "Дина", second = "Рен") else draft()
        }
        val created = dispatch(cmd(CampaignVerb.CREATE, company), next)
        revision++
        val changedPremise = "$premise Замени обоих местных жителей другими мастерами."
        val edit = cmd(CampaignVerb.EDIT, mapOf("premise" to changedPremise))
        val edited = dispatch(edit, next)
        assertEquals(edited, dispatch(edit, next))
        assertEquals(2, queries.size)
        assertEquals(2, drafts.size)
        val query = queries.last()
        assertEquals(changedPremise, query.path("premise").asText())
        val existing = trialJson.readTree("""[{"person":"Сава","role":"Мастер"},{"person":"Лина","role":"Мастер"}]""")
        assertEquals(existing, query.path("existingPeople"))
        assertEquals(listOf("Дина", "Рен"), people(edited).map { it.path("person").asText() })
        revision++
        val undone = dispatch(cmd(CampaignVerb.UNDO), next)
        assertEquals(people(created), people(undone))
        assertEquals(2, queries.size)
        assertEquals(2, drafts.size)
        useStore {
            val save = requireNotNull(it.load(base))
            val state = CampaignDelta.decodeCurrent(save.payload)
            assertEquals(3L, save.stateVersion)
            assertEquals(premise, state.base.story.group.premise)
            assertTrue(state.base.previous.isEmpty())
            assertTrue(state.residents.previous.isEmpty())
            assertEquals(mapOf(ResidentKey.OPENING to "Мастер", ResidentKey.SECOND to "Мастер"), state.residents.roles?.current)
            assertEquals(3, it.history(base, 0L, Long.MAX_VALUE).size)
        }
    }
}

/** Shared real-storage setup and provider contract assertions for roster commands. */
internal open class OpeningRosterFixture : CampaignRuntimeFixture() {
    protected val premise = "На мысу живут ровно два мастера. Герой 1 и Герой 2 прибывают на лодке."
    protected val company get() = group.copy(premise = premise)
    protected val queries = mutableListOf<JsonNode>()
    protected val drafts = mutableListOf<JsonNode>()
    protected val log get() = directory.resolve("architect-attempts.jsonl")
    protected open val extractor = StoryPort { role, context ->
        assertEquals(StoryRole.ARCHITECT, role)
        val query = trialJson.readTree(context)
        assertTrue(query.path("openingRosterQuery").asBoolean())
        assertEquals(company.heroes.map { it.character }, query.path("heroNames").map { it.asText() })
        assertTrue("ровно два мастера" in query.path("premise").asText())
        assertFalse(query.has("editingDraft"))
        queries.add(query)
        val edit = if (query.has("existingPeople")) """"keepExisting":false,""" else ""
        val resident = """{"name":null,"role":"Мастер"}"""
        """{$edit"explicitCount":2,"countText":"ровно два мастера","residents":[$resident,$resident]}"""
    }

    /** Reopen the real store and scope the roster cache to this command, as the console does. */
    protected fun dispatch(command: CampaignCommand, next: StoryPort): Map<String, Any?> {
        val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(path, expectedCatalogHash()).use { catalog ->
            var result: Map<String, Any?>? = null
            useStore {
                val audit = architectJournal(directory, command, it.gameId(base))
                val director = OpeningRosterDirector(extractor, next)
                val turn = TurnDispatcher(it, pin, director, catalog, DicePort { error("Unexpected dice") }, audit = audit)
                result = turn.dispatch(base, command)
            }
            return requireNotNull(result)
        }
    }

    protected fun checkDraftContext(role: StoryRole, context: String) {
        assertEquals(StoryRole.ARCHITECT, role)
        val request = trialJson.readTree(context)
        assertFalse(request.has("openingRosterQuery"))
        assertEquals(2, request.path("openingRosterSize").asInt())
        val fixed = trialJson.readTree(
            """{"personRole":"Мастер","secondRole":"Мастер","thirdPerson":"","thirdRole":"","thirdNeed":""}""",
        )
        assertEquals(fixed, request.path("openingRoster"))
        drafts.add(request)
    }

    protected fun draft(first: String = "Сава", second: String = "Лина", extra: Boolean = false): String {
        val setting = Setting("Мыс", first, "Найти карту острова", "Ветер стих", "Сохранить лодку", "Посетить сад")
        val node = trialJson.valueToTree<ObjectNode>(setting)
        node.put("personRole", "Мастер").put("secondPerson", second)
            .put("secondRole", "Мастер").put("secondNeed", "Отремонтировать маяк")
        node.put("thirdPerson", if (extra) "Рен" else "")
            .put("thirdRole", if (extra) "Мастер" else "")
            .put("thirdNeed", if (extra) "Собрать урожай" else "")
        return node.toString()
    }

    protected fun people(view: Map<String, Any?>): JsonNode = trialJson.valueToTree(view.getValue("people"))

    protected fun statuses() = Files.readAllLines(log).map { trialJson.readTree(it).path("status").asText() }
}

/** Even a fluent provider response cannot introduce or rename people in a retained cast. */
internal class OpeningRosterEditTest : OpeningRosterFixture() {
    override val extractor = StoryPort { role, context ->
        if (trialJson.readTree(context).has("existingPeople")) {
            """{"keepExisting":true,"explicitCount":null,"countText":null,"residents":[]}"""
        } else {
            super.extractor.propose(role, context)
        }
    }

    @Test
    fun weatherEditRejectsRenamesAndReopensTheCorrectedCast() {
        val initial = dispatch(cmd(CampaignVerb.CREATE, company), StoryPort { _, _ -> draft() })
        revision++
        val edit = cmd(CampaignVerb.EDIT, mapOf("premise" to "Только измени погоду. Начался снегопад."))
        var attempts = 0
        val edited = dispatch(
            edit,
            StoryPort { _, context ->
                val data = trialJson.readTree(context)
                assertEquals("Сава", data.at("/openingRoster/person").asText())
                assertEquals("Лина", data.at("/openingRoster/secondPerson").asText())
                if (++attempts == 1) draft(first = "Инга") else draft().replace("Ветер стих", "Начался снегопад")
            },
        )
        assertEquals(2, attempts)
        assertEquals(people(initial), people(edited))
        assertTrue("Начался снегопад" in edited.toString())
        assertEquals(edited, dispatch(edit, StoryPort { _, _ -> error("Replay must not call a model") }))
    }
}
