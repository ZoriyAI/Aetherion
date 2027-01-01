package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Check the actual model request, including compatibility characters outside the BMP. */
internal class OpeningUnicodeRepairTest : OpeningSpellingFixture() {
    private fun constraint(original: String, locale: String = "RU"): Regex {
        val data = repair(context(locale)).put("validationError", "MIXED_WORD:secondPerson")
        val repair = data.withObject("/openingSpellingRepair")
        repair.putArray("fields").add("secondPerson")
        repair.withObject("/draft").put("secondPerson", original)
        val output = request(StoryRole.ARCHITECT, data)
        assertEquals(data, json.readTree(output.at("/messages/1/content").asText()))
        return Regex(schema(output).at("/properties/secondPerson/pattern").asText())
    }

    @Test
    fun aSupplementaryLetterIsOneRepairPosition() {
        val rule = constraint("Л𝐚да")
        assertTrue(rule.matches("Лада"))
        assertFalse(rule.matches("Мира"))
        assertFalse(rule.matches("Лаада"))
        assertFalse(rule.matches("Л𝐚да"))
    }

    @Test
    fun severalErrorsCannotTurnARepairIntoANewPerson() {
        val rule = constraint("Мiрα")
        assertTrue(rule.matches("Мира"))
        assertFalse(rule.matches("Лена"))
        assertFalse(rule.matches("Миранда"))
        val english = constraint("Vеrа", "EN")
        assertTrue(english.matches("Vera"))
        assertFalse(english.matches("Mira"))
    }

    @Test
    fun shortAndCompoundNamesKeepValidLettersAndSeparators() {
        val short = constraint("Яn")
        assertTrue(short.matches("Ян"))
        assertFalse(short.matches("Юн"))
        val compound = constraint("Сен-Пoль")
        assertTrue(compound.matches("Сен-Поль"))
        assertFalse(compound.matches("Сенполь"))
        assertFalse(compound.matches("Лен-Поль"))
        val apostrophe = constraint("O’Nеil", "EN")
        assertTrue(apostrophe.matches("O’Neil"))
        assertFalse(apostrophe.matches("O'Neil"))
    }

    @Test
    fun aMarkedForeignLetterStillOccupiesOnePosition() {
        val rule = constraint("Лa\u0301да")
        assertTrue(rule.matches("Лада"))
        assertFalse(rule.matches("Мира"))
        assertFalse(rule.matches("Лаада"))
    }

    @Test
    fun onlyTheUnapprovedTokenMayChangeEvenInProse() {
        val data = repair(context("RU"))
        val repair = data.withObject("/openingSpellingRepair")
        val words = repair.putObject("words")
        for (field in listOf("place", "opening")) {
            repair.withObject("/draft").put(field, "Кaналы у Лαды.")
            words.putArray(field).add("Лαды")
        }
        val rules = schema(request(StoryRole.ARCHITECT, data))
        for (field in listOf("place", "opening")) {
            val rule = Regex(rules.at("/properties/$field/pattern").asText())
            assertTrue(rule.matches("Кaналы у Лады."))
            assertFalse(rule.matches("Каналы у Лады."))
            assertFalse(rule.matches("Кaналы у Лады!"))
            assertFalse(rule.matches("Кaналы у Лены."))
        }
    }

    @Test
    fun regexMetacharactersNeverEnterThePatternAndOrdinaryFallbackRemainsAvailable() {
        val fallback = constraint("М.*и+р(а)")
        assertTrue(fallback.matches("Лада"))
        assertFalse(fallback.matches("M.*и+р(а)"))
        assertFalse(fallback.matches("Ми2ра"))
    }
}
