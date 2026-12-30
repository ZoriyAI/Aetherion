package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignDraftPlaceholderHardeningTest {
    private val group = Company(
        "p1",
        "Затопленная пристань",
        listOf(
            TrialHero("p1", "Лея", ClassBasis.FIGHTER, null),
            TrialHero("p2", "Сив", ClassBasis.CLERIC, null),
        ),
    )

    @Test
    fun normalizedPlaceholderCannotEnterANeighboursNeedButOrdinarySentencesSurvive() {
        val fields = trialJson.valueToTree<com.fasterxml.jackson.databind.node.ObjectNode>(
            Setting("Мыс", "Ива", "Найти карту", "На пристани пусто.", "Починить шлюз", "Вернуть книгу"),
        )
        fields.put("secondPerson", "Кира").put("secondNeed", "ＴＯＤＯ!")
        val error = assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(group, fields.toString()) }
        assertEquals("MISSING_VALUE:secondNeed", error.reason)
        fields.put("secondNeed", "Узнать, почему отсутствует запись в журнале")
        val state = parseCampaignDraft(group, fields.toString())
        assertEquals("На пристани пусто.", state.base.story.world.opening)
    }

    @Test
    fun `rejects additional common LLM placeholder literals in draft fields`() {
        listOf("none", "todo", "placeholder", "пусто", "отсутствует").forEach { value ->
            val raw = trialJson.writeValueAsString(
                mapOf(
                    "place" to "Солёная пристань",
                    "person" to "Рада",
                    "need" to value,
                    "opening" to "Ветер стих над водой.",
                    "central" to "Починить шлюз",
                    "side" to "Найти лодку",
                ),
            )
            assertThrows(InvalidCampaignDraft::class.java, { parseCampaignDraft(group, raw) }, value)
        }
    }

    @Test
    fun mixedScriptFaultsRequireRegenerationButSuppliedNamesSurvive() {
        val setting = Setting("Мыс", "Ива", "Найти карту", "Канал купола г肿", "Починить шлюз", "Вернуть книгу")
        val raw = trialJson.writeValueAsString(setting)
        val failure = assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(group, raw) }
        assertEquals("MIXED_WORD:opening", failure.reason)
        val named = group.copy(premise = "Затопленная пристань у купола г肿")
        assertEquals(setting.opening, parseCampaignDraft(named, raw).base.story.world.opening)
    }
}
