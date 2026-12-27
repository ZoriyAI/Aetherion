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
import java.nio.file.Path

internal class CampaignControlTest : SituationTrialFixture() {
    private val company = Company("p2", "Здесь строят сады на крышах", draft(2).heroes)
    private val calls = mutableListOf<String>()
    private val story = StoryPort { role, context ->
        calls += context
        val result = when (role) {
            StoryRole.ARCHITECT -> Setting("Порт", "Лев", "Ищет ключ", "Рассвет", "Ключ", "Огород")
            StoryRole.GM -> Narration(NarrationKind.SCENE, "Горожане отошли.", "У ворот пусто.")
            StoryRole.ACTIVITY, StoryRole.TACTIC, StoryRole.CHECK -> error("unexpected check")
            StoryRole.ADVANCEMENT, StoryRole.SERVICE_INTENT, StoryRole.ACCOUNT_REVIEW -> error("unexpected assessment")
        }
        trialJson.writeValueAsString(result)
    }

    private fun command(verb: CampaignVerb, expected: Long, input: Any = emptyMap<String, String>(), who: String = "p2") =
        CampaignCommand(expected.toString().padStart(32, '0'), expected, who, verb, trialJson.valueToTree(input))

    private fun speak(expected: Long, text: String, confirmed: Boolean = true): CampaignCommand {
        val line = HeroLine("p2", MoveKind.FREE, null, text)
        return command(CampaignVerb.SPEAK, expected, mapOf("line" to line, "confirmed" to confirmed))
    }

    private fun play(recall: EpisodeRecall? = null, run: (TurnDispatcher) -> Unit) {
        val catalogPath = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(catalogPath, expectedCatalogHash()).use { catalog ->
            useStore { store ->
                run(TurnDispatcher(store, pin, story, catalog, DicePort { error("unexpected roll") }, recall))
            }
        }
    }

    @Test
    fun `only the starter revises the world and retry never rewrites a superseded revision`() {
        val create = command(CampaignVerb.CREATE, 0, company)
        play { turns ->
            assertThrows(IllegalArgumentException::class.java) { turns.dispatch(base, create.copy(seat = "p1")) }
            val initial = turns.dispatch(base, create)
            assertEquals(initial, turns.dispatch(base, create))
            assertEquals(1, calls.size)
            turns.dispatch(base, command(CampaignVerb.REJECT, 1))
            assertThrows(IllegalArgumentException::class.java) { turns.dispatch(base, command(CampaignVerb.ACCEPT, 2)) }
            val changed = command(CampaignVerb.EDIT, 2, mapOf("premise" to "Горные стеклодувы"))
            turns.dispatch(base, changed)
            assertThrows(StorageFailure.Conflict::class.java) { turns.dispatch(base, create) }
        }
        play { turns ->
            assertEquals(company.copy(premise = "Горные стеклодувы"), turns.read(base)?.get("company"))
            assertEquals(2, calls.size)
        }
    }

    @Test
    fun `unconfirmed and wrong seat commands do not reach the GM and handoff is opaque`() {
        play { turns ->
            turns.dispatch(base, command(CampaignVerb.CREATE, 0, company))
            turns.dispatch(base, command(CampaignVerb.ACCEPT, 1))
            val line = speak(2, "Пеку лепёшки")
            assertThrows(IllegalArgumentException::class.java) { turns.dispatch(base, speak(2, "Что-то ещё", false)) }
            assertThrows(IllegalArgumentException::class.java) { turns.dispatch(base, line.copy(seat = "p1")) }
            assertThrows(IllegalArgumentException::class.java) { turns.dispatch(base, command(CampaignVerb.ROLL, 2)) }
            assertEquals(1, calls.size)
            val accepted = turns.dispatch(base, line)
            assertEquals(accepted, turns.dispatch(base, line))
            assertThrows(StorageFailure.Conflict::class.java) { turns.dispatch(base, speak(2, "Я передумал")) }
            assertEquals(2, calls.size)
            turns.dispatch(base, command(CampaignVerb.PASS, 3, mapOf("next" to "p1")))
        }
        play { turns ->
            assertEquals(setOf("revision", "phase", "seat"), turns.read(base)?.keys)
            assertThrows(IllegalArgumentException::class.java) { turns.dispatch(base, command(CampaignVerb.REVEAL, 4)) }
            assertEquals("p1", turns.dispatch(base, command(CampaignVerb.REVEAL, 4, who = "p1"))["seat"])
        }
    }

    @Test
    fun `retrieval is bounded by the journal even with an untrustworthy cache and fails open to ordinary context`() {
        val fake = Exchange(HeroLine("p1", MoveKind.FREE, null, "PRIVATE"), Narration(NarrationKind.SCENE, "Нет.", "Тишина."))
        val index = EpisodeRecall { id, actor, records ->
            assertEquals(base, id)
            assertEquals("p2", actor.seat)
            if (records.isEmpty()) error("No embedding service")
            listOf(fake, records.first())
        }
        play(index) { turns ->
            turns.dispatch(base, command(CampaignVerb.CREATE, 0, company))
            turns.dispatch(base, command(CampaignVerb.ACCEPT, 1))
            repeat(8) { turns.dispatch(base, speak(it + 2L, "Заход в переулок $it")) }
            assertFalse(calls.any { it.contains("PRIVATE") })
            val context = trialJson.readTree(calls.last())
            assertEquals(6, context["recent"].size())
            assertEquals("Заход в переулок 0", context["recalled"].single()["hero"]["words"].textValue())
            assertTrue(trialJson.readTree(calls[1])["recalled"] == null)
            assertEquals(10L, turns.read(base)?.get("revision"))
        }
    }

    @Test
    fun `free goals do not advertise unchosen hooks and only an explicit return reopens a refusal`() {
        val offer = Setting("Село", "Стеклодув", "Топливо", "Вечер", "Уникальная зацепка", "Ещё одна зацепка")
        val line = HeroLine("p2", MoveKind.DECLINE, ThreadName.CENTRAL, "Нет, спасибо.")
        val scene = Exchange(line, Narration(NarrationKind.SCENE, "Понятно.", "Вечереет."))
        val evening = Evening(company, offer, listOf(scene))
        val free = HeroLine("p2", MoveKind.FREE, null, "Начинаю рисовать.")
        assertFalse(evening.context(free).contains("зацепка"))
        val question = free.copy(kind = MoveKind.QUESTION, words = "Что ещё доступно?")
        assertFalse(evening.context(question).contains(offer.central))
        assertTrue(evening.context(question.copy(seat = "p1")).contains(offer.central))
        assertTrue(evening.context(line.copy(kind = MoveKind.FOLLOW)).contains(offer.central))
    }

    @Test
    fun `unsupported or forged plans never choose outcomes for Kotlin`() {
        val payloads = listOf(
            """{"skill":"NONE","ability":"","dc":"","onSuccess":"","onFailure":""}""",
            """{"skill":"STEALTH","ability":"DEX","dc":"15","onSuccess":"a","onFailure":"b","roll":"20"}""",
            """{"skill":"STEALTH","ability":"DEX","dc":"0","onSuccess":"a","onFailure":"b"}""",
            """{"skill":"STEALTH","ability":"DEX","dc":"15","onSuccess":"a","onFailure":"a"}""",
        )
        payloads.forEach { assertNull(CampaignCheck.propose(StoryPort { _, _ -> it }, "{}")) }
    }
}
