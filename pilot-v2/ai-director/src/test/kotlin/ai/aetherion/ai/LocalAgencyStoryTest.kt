package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Captures the real adapter request; it does not evaluate a model's quality as a GM. */
internal class LocalAgencyStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val scene = """{
        "current":{"seat":"p2","kind":"FREE","words":"Предлагаю третий путь без награды."},
        "group":{"heroes":[{"seat":"p2","character":"Ина","skin":"Мастер дорог"}],
            "worldTerms":{"locale":"RU","names":{"classFIGHTER":"Страж путей"}}},
        "world":{"place":"Перевал","person":"Ори","need":"Защитить мост"},
        "people":[{"person":"Ори","need":"Защитить мост","down":false,"wounded":false}],
        "playerIntentions":[{"seat":"p2","position":2,"words":"Я хочу открыть безопасный проход."}],
        "declinedBySpeaker":["CENTRAL"],"lastDecisions":{"p2":{"CENTRAL":"DECLINE"}},
        "recent":[{"hero":{"seat":"p1","kind":"FREE","words":"Осматриваю ворота."},
            "gm":{"kind":"SCENE","reply":"Они открыты.","development":"Засов снят."}}],
        "continuity":{"partyDecisions":{"CENTRAL":{"declined":[{"seat":"p2","name":"Ина"}]}},
            "evidence":[],"statementsOnly":[{"seat":"p1","words":"Я слышал слух."}]}
    }"""

    @Test
    fun `real request preserves agency facts and attaches one guide on initial and repair narration`() {
        for (repair in listOf(false, true)) {
            val input = json.readTree(scene).deepCopy<ObjectNode>()
            if (repair) input.put("worldResponseOnly", true)
            val request = capture(StoryRole.GM, input.toString())
            val sent = json.readTree(request.at("/messages/1/content").asText())
            assertEquals(input, sent)
            assertEquals("current", sent.fieldNames().asSequence().last())
            val guide = LocalAgencyStory.instruction(StoryRole.GM, input)
            val task = instruction(request)
            assertTrue(guide.isNotBlank())
            assertEquals(1, task.windowed(guide.length).count { it == guide })
            for (phrase in listOf(
                "третий путь", "playerIntentions", "lastDecisions", "people.need", "world.need",
                "каждый житель всё знает", "слух", "личное не делай публичным", "accountFocus",
                "закрытый обмен", "придумывать обстановку", "Не обещай безусловных наград", "Kotlin",
            )) {
                assertTrue(phrase in task, phrase)
            }
            assertFalse("Защитить мост" in task || "Страж путей" in task)
            assertTrue("worldTerms.names" in task)
            assertEquals(setOf("kind", "reply", "development"), schema(request).path("properties").fieldNames().asSequence().toSet())
            assertEquals(listOf("SCENE", "ASK", "RULE"), schema(request).at("/properties/kind/enum").map { it.asText() })
        }
    }

    @Test
    fun `free scene continues the spoken reply instead of summarizing it on initial and repair requests`() {
        val flags = listOf(false, true)
        for ((repair, focused) in flags.flatMap { repair -> flags.map { repair to it } }) {
            val data = json.readTree(scene).deepCopy<ObjectNode>()
            if (repair) data.put("worldResponseOnly", true)
            if (focused) data.putObject("accountFocus").put("status", "SET")
            val task = instruction(capture(StoryRole.GM, data.toString()))
            assertTrue("сначала reply, затем development" in task)
            assertTrue("ровно одно новое наблюдаемое необязательное следствие" in task)
            assertTrue("не повтор и не перефраз reply" in task)
            assertFalse("В development сохрани только показанное в reply" in task)
            assertFalse("В development опиши его реакцию с тем же смыслом" in task)
        }
    }

    @Test
    fun `agency narration is absent from questions decisions and mechanical roles`() {
        val data = json.readTree(scene)
        for (role in StoryRole.entries - StoryRole.GM) assertEquals("", LocalAgencyStory.instruction(role, data))
        for (kind in listOf("QUESTION", "FOLLOW", "DECLINE")) {
            val input = data.deepCopy<ObjectNode>()
            (input.path("current") as ObjectNode).put("kind", kind)
            assertEquals("", LocalAgencyStory.instruction(StoryRole.GM, input))
            input.putObject("accountFocus").put("status", "SET")
            assertTrue("В development опиши его реакцию с тем же смыслом" in LocalAccountStory.relatedGuide(StoryRole.GM, input))
            assertFalse("новое наблюдаемое необязательное следствие" in instruction(capture(StoryRole.GM, input.toString())))
        }
        assertEquals("", LocalAgencyStory.instruction(StoryRole.GM, json.readTree("{}")))
    }

    @Test
    fun `focused prior agreement retains the free choice guide without adding a new output protocol`() {
        val data = json.readTree(scene).deepCopy<ObjectNode>()
        data.put("worldResponseOnly", true)
        data.putObject("accountFocus").put("status", "SET").put("position", 4)
            .put("reply", "Можно пройти.").put("development", "Проход открыт до заката.")
        val request = capture(StoryRole.GM, data.toString())
        assertTrue(LocalAgencyStory.instruction(StoryRole.GM, data) in instruction(request))
        assertEquals(data, json.readTree(request.at("/messages/1/content").asText()))
    }
}
