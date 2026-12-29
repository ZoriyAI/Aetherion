package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalMonkAppearanceStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun optionalMonkTermsRemainWorldDataForArchitectAndNarratorInBothLanguages() {
        for (locale in listOf("RU", "EN")) {
            val ru = locale == "RU"
            val terms = mapOf(
                "locale" to locale,
                "names" to mapOf(
                    "MARTIAL_ARTS" to if (ru) "Ритм ветра" else "Wind rhythm",
                    "FLURRY_OF_BLOWS" to if (ru) "Танец бури" else "Storm dance",
                ),
                "appearances" to mapOf(
                    "MARTIAL_ARTS" to if (ru) "Ладонь движется вслед за тихим выдохом." else "An open palm follows a quiet breath.",
                    "FLURRY_OF_BLOWS" to
                        if (ru) "Быстрые движения следуют ритму грозы." else "Swift movements follow the rhythm of thunder.",
                ),
            )
            for (role in listOf(StoryRole.ARCHITECT, StoryRole.GM)) {
                val group = mapOf("worldTerms" to terms)
                val data = json.writeValueAsString(if (role == StoryRole.ARCHITECT) group else mapOf("group" to group))
                val request = capture(role, data)
                assertEquals(json.readTree(data), json.readTree(request.at("/messages/1/content").asText()))
                val task = instruction(request)
                assertTrue("Это данные мира" in task)
                assertTrue("не назначай цель, попадание, эффект или исход" in task)
                assertFalse(listOf("MARTIAL_ARTS", "FLURRY_OF_BLOWS", "Wind rhythm", "Ритм ветра").any(task::contains))
            }
        }
    }

    @Test
    fun oldWorldDoesNotAcquireNewTermsOrPresentationInstructions() {
        val terms = """{"locale":"EN","names":{"classMONK":"Road keeper"}}"""
        for (role in listOf(StoryRole.ARCHITECT, StoryRole.GM)) {
            val group = """{"worldTerms":$terms}"""
            val data = if (role == StoryRole.ARCHITECT) group else """{"group":$group}"""
            val request = capture(role, data)
            assertEquals(json.readTree(data), json.readTree(request.at("/messages/1/content").asText()))
            val task = instruction(request)
            assertFalse("worldTerms.appearances" in task || "MARTIAL_ARTS" in task || "FLURRY_OF_BLOWS" in task)
        }
    }
}
