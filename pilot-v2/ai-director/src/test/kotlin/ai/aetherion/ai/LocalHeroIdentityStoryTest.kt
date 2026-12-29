package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalHeroIdentityStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val heroes = """[{"seat":"p1","character":"Леон","gender":"FEMALE"},
        {"seat":"p2","character":"Мария","gender":"MALE"},{"seat":"p3","character":"Ива"}]"""

    @Test
    fun `architect and narrator receive explicit per seat grammar without inferring missing choices`() {
        val group = """{"heroes":$heroes}"""
        val scene = """{"group":$group,"current":{"seat":"p2","kind":"FREE","words":"Смотрю на реку"}}"""
        for ((role, data) in listOf(StoryRole.ARCHITECT to group, StoryRole.GM to scene)) {
            val request = capture(role, data)
            val received = json.readTree(request.at("/messages/1/content").asText())
            assertEquals(json.readTree(data), received)
            val task = instruction(request)
            for (phrase in listOf("FEMALE", "MALE", "seat", "не указан", "Не выводи пол", "правила D&D")) {
                assertTrue(phrase in task, phrase)
            }
            assertFalse("Леон" in task || "Мария" in task)
        }
    }

    @Test
    fun `architect retry retains gender while removing names and keeps grammar instructions`() {
        val data = """{"heroes":$heroes,"validationError":"RESIDENT_IS_HERO","rulesReference":{}}"""
        val request = capture(StoryRole.ARCHITECT, data)
        val received = json.readTree(request.at("/messages/1/content").asText())
        assertEquals("FEMALE", received.at("/heroes/0/gender").asText())
        assertEquals("MALE", received.at("/heroes/1/gender").asText())
        assertFalse(received.at("/heroes/2").has("gender"))
        assertFalse(received.at("/heroes/0").has("character"))
        assertTrue("Не выводи пол" in instruction(request))
    }

    @Test
    fun `legacy roster is not enriched and interpreter roles receive no identity instruction`() {
        val data = json.readTree("""{"heroes":[{"seat":"p1","character":"Нина","skin":"Королева"}]}""")
        val request = capture(StoryRole.ARCHITECT, data.toString())
        assertEquals(data, json.readTree(request.at("/messages/1/content").asText()))
        assertEquals("", LocalHeroIdentityStory.instruction(StoryRole.ARCHITECT, data))
        assertEquals("", LocalHeroIdentityStory.instruction(StoryRole.GM, json.readTree("""{"group":$data}""")))
        val activity = json.createObjectNode().put("current", "Иду спать")
        activity.set<ObjectNode>("group", data)
        assertFalse("heroes.gender" in instruction(capture(StoryRole.ACTIVITY, activity.toString())))
    }

    @Test
    fun `explicit heritage guides cultural context without assigning gender biography or species bonuses`() {
        val group = """{"heroes":[{"seat":"p1","character":"Леон","heritage":"Народ островов"},
            {"seat":"p2","character":"Мария"}]}"""
        val scene = """{"group":$group,"current":{"seat":"p1","kind":"FREE","words":"Рассказываю о ремесле"}}"""
        for ((role, data) in listOf(StoryRole.ARCHITECT to group, StoryRole.GM to scene)) {
            val request = capture(role, data)
            assertEquals(json.readTree(data), json.readTree(request.at("/messages/1/content").asText()))
            val guide = LocalHeroIdentityStory.instruction(role, json.readTree(data))
            val phrases = listOf("heroes.heritage", "seat", "эпохой", "названиями навыков", "черты вида", "Не угадывай народ и пол")
            for (phrase in phrases) assertTrue(phrase in guide, phrase)
            assertFalse("Народ островов" in instruction(request))
            assertFalse("heroes.gender —" in guide)
            assertTrue("Не навязывай биографию" in guide)
        }
        assertFalse("heroes.heritage" in LocalHeroIdentityStory.instruction(StoryRole.ARCHITECT, json.readTree("""{"heroes":$heroes}""")))
    }

    @Test
    fun `origin choice belongs to its seat while sheet remains sole mechanical authority`() {
        val group = """{"heroes":[{"seat":"p1","heritage":"Жители рек","originId":"origin-1"},{"seat":"p2"}]}"""
        for ((role, data) in listOf(StoryRole.ARCHITECT to group, StoryRole.GM to """{"group":$group}""")) {
            val request = capture(role, data)
            assertEquals(json.readTree(data), json.readTree(request.at("/messages/1/content").asText()))
            for (phrase in listOf(
                "heroes.originId",
                "seat",
                "life",
                "example",
                "SHEET",
                "вправе заменить",
                "не даёт бонуса",
                "Отсутствие originId",
            )) {
                assertTrue(phrase in instruction(request), phrase)
            }
        }
        val both = json.readTree("""$group""") as ObjectNode
        both.set<ObjectNode>("group", json.readTree(group) as ObjectNode)
        for (role in StoryRole.entries - setOf(StoryRole.ARCHITECT, StoryRole.GM)) {
            assertEquals("", LocalHeroIdentityStory.instruction(role, both))
        }
        assertFalse("heroes.originId" in LocalHeroIdentityStory.instruction(StoryRole.ARCHITECT, json.readTree("""{"heroes":$heroes}""")))
    }
}
