package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A mixed question uses attributed, exact public outcomes instead of restating intentions. */
internal class PublicSequenceInquiryTest {
    @Test
    fun ordinaryMixedTrioQuestionUsesOnlySpanReportsAndKeepsConfirmedEffects() {
        val data = trio()
        val question = "Что каждый из нас нарисовал на доске по порядку и что получилось в результате? " +
            "Где находятся треугольник, точки и черта?"
        val roles = mutableListOf<StoryRole>()
        val director = StoryPort { role, request ->
            roles += role
            if (role == StoryRole.GM) {
                trialJson.writeValueAsString(SceneOffer("SPAN_1_3", "Все нарисовали круг.", ""))
            } else {
                val input = trialJson.readTree(request)
                assertEquals(setOf("witnessInquiry", "current", "reports"), input.fieldNames().asSequence().toSet())
                assertEquals("SEQUENCE", input.path("witnessInquiry").asText())
                assertEquals(question, input.path("current").asText())
                assertEquals(10, input.path("reports").size())
                """{"scope":"BOTH","evidence":["E8","E2","E5"]}"""
            }
        }
        val before = data.toString()
        val result = WitnessInquiry(director, question).question(before) as PublicQuote
        assertEquals(
            "Заявка → запись: Лада — «Заявка 1.» → «Треугольник в левой части доски ровный, с чёткими углами.» " +
                "Егор — «Заявка 2.» → «Мел касается доски справа от треугольника — две белые точки, разнесённые на пару ладоней.» " +
                "Вера — «Заявка 3.» → «Чиркание мела по доске — короткая горизонтальная линия легла под двумя точками, соединив их снизу.»",
            result.text,
        )
        assertTrue(result.text.length <= PUBLIC_LINE_LIMIT)
        assertEquals(before, data.toString())
        assertEquals(listOf(StoryRole.GM, StoryRole.ACCOUNT_REVIEW), roles)
    }

    private fun trio(): com.fasterxml.jackson.databind.node.ObjectNode {
        val data = scene()
        val heroes = data.withObject("/group").putArray("heroes")
        listOf("Лада", "Егор", "Вера").forEachIndexed { i, name -> heroes.addObject().put("seat", "p${i + 1}").put("character", name) }
        val replies = listOf(
            "Мел скрипит по сухой поверхности, оставляя белый след. Треугольник в левой части доски ровный, с чёткими углами. Меловая пыль оседает на кончиках пальцев.",
            "Мел касается доски справа от треугольника — две белые точки, разнесённые на пару ладоней. Треугольник слева остался нетронутым, его контур не смазан.",
            "Чиркание мела по доске — короткая горизонтальная линия легла под двумя точками, соединив их снизу. Треугольник слева и сами точки не тронуты, меловая пыль тонким слоем покрывает край доски.",
        )
        replies.forEachIndexed { i, reply ->
            move(data, i + 1, "Заявка ${i + 1}.", reply).apply {
                withObject("/hero").put("seat", "p${i + 1}")
                withObject("/gm").put("development", "Свидетель наблюдает.")
            }
        }
        return data
    }
}
