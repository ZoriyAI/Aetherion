package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class ClassPortraitTest {
    @Test
    fun anUnsourcedWorldConceptPersistsWithoutClaimingExternalEvidence() {
        val base = ClassBasis.WARLOCK
        val name = "Лоцман"
        val terms = WorldTerms(
            "RU",
            mapOf("classWARLOCK" to name, "classCLERIC" to "Певчий"),
            portraits = mapOf(
                base to ClassPortrait("Хранитель створов", "Вы заключили договор с голосом маяка."),
                ClassBasis.CLERIC to ClassPortrait("Лекарь", "Молитвы звучат на пристани."),
            ),
        )
        val decoded = trialJson.readValue(trialJson.writeValueAsBytes(terms), WorldTerms::class.java)
        assertEquals(terms, decoded)
        val company = Company("p1", "В море тумана", listOf(hero(base).copy(seat = "p1")), decoded)
        val group = company.narrationGroup(HeroLine("p1", MoveKind.FREE, null, "Слушаю ветер."))
        assertEquals(mapOf(base to terms.portraits?.get(base)), group.worldTerms?.portraits)
        assertEquals(null, group.worldTerms?.lore)
    }

    @Test
    fun aPortraitCannotCreateRulesOrAnUnknownClass() {
        val base = """{"locale":"RU","names":{"classWARLOCK":"Страж"},"portraits":"""
        val valid = """{"path":"Защитник","hook":"Он охраняет путь."}"""
        for (payload in listOf("null", "{}", """{"INVENTED":$valid}""", """{"CLERIC":$valid}""", """{"WARLOCK":{"hp":30}}""")) {
            assertThrows(IllegalArgumentException::class.java) { readWorldTerms(trialJson.readTree("$base$payload}")) }
        }
    }
}
