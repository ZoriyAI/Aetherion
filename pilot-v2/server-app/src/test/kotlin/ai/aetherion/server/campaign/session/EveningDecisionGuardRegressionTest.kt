package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class EveningDecisionGuardRegressionTest : SituationTrialFixture() {
    private val world = Setting("Бухта", "Маячница", "Ищет брата", "Волны светятся.", "Найти лодку", "Починить фонарь")
    private val group = Company(
        "p1",
        "Мир светящихся волн",
        listOf(TrialHero("p1", "Арина", ClassBasis.BARD, "Менестрель")),
    )

    private val scene = Narration(NarrationKind.SCENE, "Расскажите подробнее.", "Маячница откладывает фонарь.")
    private val free = playerLine("p1", "Смотрю на море")

    private fun port(response: Narration = scene) = StoryPort { role, _ ->
        trialJson.writeValueAsString(if (role == StoryRole.ARCHITECT) world else response)
    }

    @Test
    fun confirmedDecisionsRequireASceneAndCanBeRetriedAfterReopen() {
        val follow = playerLine("p1", "/беру 1")
        val decline = playerLine("p1", "/отказ 2")
        useStore { db ->
            val initial = EveningTable(db, pin, port()).start(base, group)
            for (kind in listOf(NarrationKind.ASK, NarrationKind.ANSWER, NarrationKind.RULE)) {
                val table = EveningTable(db, pin, port(Narration(kind, "Ответ", "")))
                for (decision in listOf(follow, decline)) {
                    assertThrows(UnrecordedDecision::class.java) { table.play(base, 0, decision, true) }
                    assertEquals(initial, table.read(base))
                }
                assertEquals(kind, table.play(base, 0, free, true)?.kind)
            }
        }
        useStore { db ->
            val table = EveningTable(db, pin, port())
            assertEquals(scene, table.play(base, 0, follow, true))
            assertEquals(scene, table.play(base, 1, decline, true))
        }
        useStore { db ->
            val saved = EveningTable(db, pin, port()).read(base)
            assertEquals(listOf(follow, decline), saved.history.map { it.hero })
            assertEquals(mapOf(ThreadName.CENTRAL to MoveKind.FOLLOW, ThreadName.SIDE to MoveKind.DECLINE), saved.progress()["p1"])
        }
    }
}
