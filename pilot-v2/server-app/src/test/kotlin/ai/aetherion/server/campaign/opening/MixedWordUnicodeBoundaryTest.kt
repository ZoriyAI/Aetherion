package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** New Architect drafts reject unsupplied Unicode script contamination without changing source text. */
internal class MixedWordUnicodeBoundaryTest {
    private val group = Company(
        "p1",
        "Таможня ветров",
        listOf(TrialHero("p1", "Лея", ClassBasis.FIGHTER, null)),
    )

    private fun draft(place: String): ObjectNode = trialJson.valueToTree<ObjectNode>(
        Setting(place, "Ива", "Найти карту", "Туман над водой.", "Починить шлюз", "Вернуть книгу"),
    )

    @Test
    fun mathematicalAlphanumericLetterInsideCyrillicWordIsRejected() {
        val node = draft("К\uD835\uDC1Aналы")
        assertEquals(listOf("place"), mixedDraftFields(group, node))
        val failure = assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(group, node.toString()) }
        assertEquals("MIXED_WORD:place", failure.reason)
    }

    @Test
    fun greekLetterInsideCyrillicWordIsRejected() {
        val node = draft("К\u03B1налы")
        assertEquals(listOf("place"), mixedDraftFields(group, node))
        val failure = assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(group, node.toString()) }
        assertEquals("MIXED_WORD:place", failure.reason)
    }

    @Test
    fun ordinaryLatinHanAndMarkedContaminationAreStillRejected() {
        for (word in listOf("Кaналы", "Кａналы", "К中налы", "К\u0301αналы", "Кa\u0301налы")) {
            assertEquals(listOf("place"), mixedDraftFields(group, draft(word)), word)
        }
    }

    @Test
    fun separateLanguagesPureScriptsNumbersAndRomanNumeralsStayValid() {
        for (word in listOf("Каналы", "Canals", "Κανάλι", "中a", "Канал River", "ГенрихⅣ", "К𝟚налы")) {
            val node = draft(word)
            assertTrue(mixedDraftFields(group, node).isEmpty(), word)
            assertEquals(word, parseCampaignDraft(group, node.toString()).base.story.world.place)
        }
    }

    @Test
    fun tableWordsUseEquivalentNormalizationWithoutRewritingEitherSource() {
        val premise = "Причал К\uD835\uDC1Aналы и Ки\u0306aлы"
        val supplied = group.copy(premise = premise)
        val node = draft("Кaналы у Кйaлы").put("opening", "Видны К𝐚налы и Ки\u0306aлы")
        val before = node.toString()
        assertTrue(mixedDraftFields(supplied, node).isEmpty())
        assertEquals(before, node.toString())
        assertEquals(premise, supplied.premise)
        assertEquals(node.path("place").asText(), parseCampaignDraft(supplied, before).base.story.world.place)
    }

    @Test
    fun everyPlayerIdentitySourceAndAcceptedAliasCanAuthorizeItsOwnWord() {
        val word = "Кαналы"
        val hero = group.heroes.single()
        val sources = listOf(
            group.copy(premise = "Рядом $word"),
            group.copy(heroes = listOf(hero.copy(character = word))),
            group.copy(heroes = listOf(hero.copy(skin = word))),
            group.copy(heroes = listOf(hero.copy(heritage = word))),
            group.copy(worldTerms = WorldTerms("RU", mapOf("classFIGHTER" to word))),
        )
        for (source in sources) assertTrue(mixedDraftFields(source, draft(word)).isEmpty())
    }

    @Test
    fun relatedLongerWordsAndOtherInflectionsCannotAuthorizeAnUnsuppliedWord() {
        for (premise in listOf("ПриКaналы", "Кaналах", "Кaналы\u0301")) {
            assertEquals(listOf("place"), mixedDraftFields(group.copy(premise = premise), draft("Кaналы")), premise)
        }
    }

    @Test
    fun eachMixedWordAndEveryAffectedFieldRequiresItsOwnAdmission() {
        val supplied = group.copy(premise = "Рядом Кaналы")
        val node = draft("Кaналы и Кαналы").put("opening", "Видны К𝐚налы и Лαда")
        assertEquals(listOf("place", "opening"), mixedDraftFields(supplied, node))
        val error = assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(supplied, node.toString()) }
        assertEquals("MIXED_WORD:place", error.reason)
    }
}
