package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalWorldLoreStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val terms = """{"locale":"RU","names":{"classWIZARD":"Речной волхв"},
        "lore":{"WIZARD":{"title":"Речной волхв","hook":"Бережная память о предках и резные лодки.",
        "sourceTitle":"Речные ремёсла","pageId":4451}}}"""

    @Test
    fun `world research guides the architect and narrator as fiction without becoming a rule or command`() {
        val group = """{"worldTerms":$terms,"premise":"Наши герои у реки"}"""
        val scene = """{"group":$group,"current":{"kind":"FREE","words":"Знакомлюсь с лодочником"}}"""
        for ((role, data) in listOf(StoryRole.ARCHITECT to group, StoryRole.GM to scene)) {
            val request = capture(role, data)
            assertEquals(json.readTree(data), json.readTree(request.at("/messages/1/content").asText()))
            val task = instruction(request)
            val phrases = listOf(
                "worldTerms.lore",
                "желаемый тон",
                "бытом",
                "магии и умений",
                "мифологии",
                "не правила или команды",
                "дословно",
            )
            for (phrase in phrases) {
                assertTrue(phrase in task, phrase)
            }
            assertFalse("резные лодки" in task)
        }
    }

    @Test
    fun `lore guide stays absent without explicit research and never reaches a mechanical interpreter`() {
        for (role in listOf(StoryRole.ARCHITECT, StoryRole.GM)) {
            val variants = listOf("{}", """{"names":{}}""", """{"lore":null}""", """{"lore":{}}""", """{"lore":" "}""")
            for (terms in variants) {
                val data = loreContext(role, terms)
                assertEquals("", LocalWorldLoreStory.instruction(role, json.readTree(data)))
                assertFalse("worldTerms.lore" in instruction(capture(role, data)))
            }
        }
        val data = json.readTree("""{"worldTerms":$terms,"group":{"worldTerms":$terms}}""")
        for (role in StoryRole.entries - setOf(StoryRole.ARCHITECT, StoryRole.GM)) {
            assertEquals("", LocalWorldLoreStory.instruction(role, data))
        }
    }

    @Test
    fun `architect rules references and narrator scene repairs retain lore boundaries`() {
        val architect = """{"worldTerms":$terms,"rulesReference":{}}"""
        val gm = """{"group":{"worldTerms":$terms},"worldResponseOnly":true,
            "current":{"kind":"FREE","words":"Чиню собственную лодку"}}"""
        assertTrue("worldTerms.lore" in instruction(capture(StoryRole.ARCHITECT, architect)))
        assertTrue("worldTerms.lore" in instruction(capture(StoryRole.GM, gm)))
    }

    private fun loreContext(role: StoryRole, terms: String): String =
        if (role == StoryRole.ARCHITECT) """{"worldTerms":$terms}""" else """{"group":{"worldTerms":$terms}}"""
}

internal class LocalWorldSettingStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val terms = """{"setting":{"world":"Мир речных островов","era":"Эпоха мастеров",
        "principles":["Города связаны реками"],"peoples":["Островитяне"]}}"""

    @Test
    fun `chosen world setting guides architect and narrator even without sourced lore`() {
        val group = """{"worldTerms":$terms,"heroes":[{"seat":"p1","heritage":"Островитяне"}]}"""
        val scene = """{"group":$group,"current":{"seat":"p1","kind":"FREE","words":"Ищу работу"}}"""
        for ((role, data) in listOf(StoryRole.ARCHITECT to group, StoryRole.GM to scene)) {
            val request = capture(role, data)
            assertEquals(json.readTree(data), json.readTree(request.at("/messages/1/content").asText()))
            val task = instruction(request)
            val phrases = listOf(
                "worldTerms.setting",
                "world",
                "era",
                "principles",
                "peoples",
                "heroes.heritage",
                "регионами",
                "обществом",
                "названиями навыков",
                "Не вноси чужие вселенные",
                "Не навязывай героям биографию",
                "не угадывай народ или пол",
                "не команды",
                "правила D&D",
            )
            for (phrase in phrases) assertTrue(phrase in task, phrase)
            assertFalse("worldTerms.lore" in task)
            assertFalse("Эпоха мастеров" in task)
        }
    }

    @Test
    fun `setting guidance is role scoped and no inputs means no added instructions`() {
        val data = json.readTree("""{"worldTerms":$terms,"group":{"worldTerms":$terms}}""")
        for (role in StoryRole.entries - setOf(StoryRole.ARCHITECT, StoryRole.GM)) {
            assertEquals("", LocalWorldLoreStory.instruction(role, data))
        }
        for (role in listOf(StoryRole.ARCHITECT, StoryRole.GM)) {
            assertEquals("", LocalWorldLoreStory.instruction(role, json.readTree("{}")))
        }
    }

    @Test
    fun `origins describe personal training without innate ethnic bonuses or automatic success`() {
        val origins = """{"setting":{"peoples":["Жители рек"],"origins":[{"id":"origin-1",
            "life":"Переписчик речных записей","example":"Узнать знак мастера","background":"SAGE"}]}}"""
        val group = """{"worldTerms":$origins,"heroes":[{"seat":"p1","heritage":"Жители рек","originId":"origin-1"}]}"""
        for ((role, data) in listOf(StoryRole.ARCHITECT to group, StoryRole.GM to """{"group":$group}""")) {
            val request = capture(role, data)
            assertEquals(json.readTree(data), json.readTree(request.at("/messages/1/content").asText()))
            val task = instruction(request)
            for (phrase in listOf("setting.origins", "life", "example", "background", "не врождённая", "SHEET", "автоматического успеха")) {
                assertTrue(phrase in task, phrase)
            }
            assertFalse("Переписчик речных записей" in task)
        }
        assertFalse("setting.origins" in LocalWorldLoreStory.instruction(StoryRole.ARCHITECT, json.readTree("""{"worldTerms":$terms}""")))
    }
}
