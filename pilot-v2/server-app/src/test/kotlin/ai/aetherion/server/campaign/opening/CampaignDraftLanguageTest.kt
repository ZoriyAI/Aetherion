package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignDraftLanguageTest {
    private val group = Company(
        "p1",
        "Затопленная пристань",
        listOf(
            TrialHero("p1", "Лея", ClassBasis.FIGHTER, null),
            TrialHero("p2", "Сив", ClassBasis.CLERIC, null),
        ),
    )

    @Test
    fun unprovidedLowercaseDiacriticInsertionRejectsANewRussianDraft() {
        for ((field, text) in mapOf(
            "need" to "Продавить цену на свой último самовар, чтобы расплатиться с лодочником.",
            "opening" to "На пристани todavía тихо.",
            "central" to "Найти чужой último самовар",
            "side" to "Вернуть старый último самовар",
            "secondNeed" to "Найти свой último самовар",
        )) {
            val fields = ordinaryDraft().put(field, text)
            if (field == "secondNeed") fields.put("secondPerson", "Кира")
            val failure = assertThrows(InvalidCampaignDraft::class.java, {
                parseCampaignDraft(group.copy(worldTerms = WorldTerms("RU", emptyMap())), fields.toString())
            }, field)
            assertEquals("MIXED_LANGUAGE:$field", failure.reason)
        }
    }

    @Test
    fun suppliedWordsAndNamesRemainValidAcrossUnicodeNormalization() {
        val text = "Продавить цену на свой último самовар"
        val raw = ordinaryDraft().put("need", text).toString()
        for (supplied in listOf(
            group.copy(premise = "Затопленная пристань. Самовар зовётся u\u0301ltimo."),
            group.copy(heroes = group.heroes.mapIndexed { i, hero -> if (i == 0) hero.copy(skin = "último") else hero }),
            group.copy(worldTerms = WorldTerms("RU", mapOf("classFIGHTER" to "último"))),
        )) {
            assertEquals(text, parseCampaignDraft(supplied, raw).base.story.world.need)
        }
        val named = ordinaryDraft().put("person", "último").put("need", "Найти жителя último утром")
        assertEquals("último", parseCampaignDraft(group, named.toString()).base.story.world.person)
    }

    @Test
    fun namesBrandsRulesAndDelimitedBorrowingsRemainValid() {
        for (text in listOf(
            "Найти мастера Álvaro утром",
            "Принести приборы IKEA домой",
            "Принести новый iPhone домой",
            "Обсудить правила D&D сегодня",
            "Подать гостям crème brûlée утром",
            "Заказать напиток «café» утром",
            "Принести набор café-au-lait домой",
            "Найти свой dernier самовар",
        )) {
            assertEquals(text, parseCampaignDraft(group, ordinaryDraft().put("need", text).toString()).base.story.world.need)
        }
    }

    @Test
    fun explicitlyEnglishAndBilingualPremisesKeepTheirLanguageChoices() {
        val text = "Продавить цену на свой último самовар"
        val raw = ordinaryDraft().put("need", text).toString()
        val english = group.copy(worldTerms = WorldTerms("EN", emptyMap()))
        val bilingual = group.copy(premise = "Двуязычный порт. Vecinos hablan español.", worldTerms = WorldTerms("RU", emptyMap()))
        assertEquals(text, parseCampaignDraft(english, raw).base.story.world.need)
        assertEquals(text, parseCampaignDraft(bilingual, raw).base.story.world.need)
    }

    @Test
    fun rejectedLanguageInsertionUsesTheExistingSingleRegenerationPath() {
        val corrected = ordinaryDraft().toString()
        val invalid = ordinaryDraft().put("need", "Продавить цену на свой último самовар").toString()
        val contexts = mutableListOf<String>()
        val statuses = mutableListOf<DraftStatus>()
        val director = ai.aetherion.ai.StoryPort { _, context ->
            contexts += context
            if (contexts.size == 1) invalid else corrected
        }
        val state = ArchitectGeneration(director, DraftAudit { _, status, _ -> statuses += status })
            .propose(group, trialJson.createObjectNode())
        assertEquals(2, contexts.size)
        assertEquals("MIXED_LANGUAGE:need", trialJson.readTree(contexts.last()).path("validationError").asText())
        assertEquals(listOf(DraftStatus.REQUESTED, DraftStatus.REGENERATE, DraftStatus.REQUESTED, DraftStatus.VALIDATED), statuses)
        assertEquals("Найти карту", state.base.story.world.need)
    }

    @Test
    fun acceptedSaveReaderPreservesEarlierMixedLanguageProse() {
        val setting = Setting("Мыс", "Ива", "Продавить цену на свой último самовар", "Тихо.", "Починить шлюз", "Вернуть книгу")
        val saved = CampaignSessionV1.initial(group, setting)
        val restored = trialJson.readValue(trialJson.writeValueAsString(saved), CampaignSessionV1::class.java)
        assertEquals(setting.need, restored.story.world.need)
    }

    @Test
    fun newDistrictPreservesAcceptedThreadsButStillValidatesEveryNewDescription() {
        val previous = Setting("Мыс", "Ива", "Найти карту", "Тихо.", "Найти свой último самовар", "Вернуть старый todavía самовар")
        val draft = ordinaryDraft().also {
            it.remove("central")
            it.remove("side")
        }
            .put("secondPerson", "").put("secondNeed", "")
            .put("thirdPerson", "").put("thirdNeed", "").put("feet", DISTANCE_STEP_FEET.toString())
        assertEquals("Найти карту", parseDistrict(group, previous, draft.toString()).district.need)
        for (field in listOf("need", "opening", "secondNeed", "thirdNeed")) {
            val invalid = draft.deepCopy().put(field, "Найти свой último самовар")
            if (field == "secondNeed" || field == "thirdNeed") invalid.put("secondPerson", "Кира").put("secondNeed", "Найти книгу")
            if (field == "secondNeed") invalid.put("secondNeed", "Найти свой último самовар")
            if (field == "thirdNeed") invalid.put("thirdPerson", "Рен")
            val failure = assertThrows(InvalidCampaignDraft::class.java) { parseDistrict(group, previous, invalid.toString()) }
            assertEquals("MIXED_LANGUAGE:$field", failure.reason)
        }
    }

    private fun ordinaryDraft() = trialJson.valueToTree<com.fasterxml.jackson.databind.node.ObjectNode>(
        Setting("Мыс", "Ива", "Найти карту", "На пристани пусто.", "Починить шлюз", "Вернуть книгу"),
    )
}
