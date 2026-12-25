package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class EveningTest : SituationTrialFixture() {
    private val world = Setting("Бухта", "Маячница", "Ищет брата", "Волны светятся.", "Найти лодку", "Починить фонарь")
    private val scene = Narration(NarrationKind.SCENE, "Заходите!", "Маячница вспоминает песню.")
    private val group = group(3, 2)
    private val free = playerLine("p1", "Напеваю любимый мотив")
    private val calls = mutableListOf<Pair<StoryRole, String>>()

    private fun group(count: Int, initiator: Int) = Company(
        "p$initiator",
        "Мир светящихся волн",
        (1..count).map { TrialHero("p$it", "Герой $it", ClassBasis.BARD, "Менестрель") },
    )

    private fun port(response: Any = scene) = StoryPort { role, context ->
        calls += role to context
        trialJson.writeValueAsString(if (role == StoryRole.ARCHITECT) world else response)
    }

    @Test
    fun everySeatCanStartButOnlyOneSuppliesThePremise() = useStore { storage ->
        val table = EveningTable(storage, pin, port())
        for (n in 1..4) {
            for (first in 1..n) {
                val company = group(n, first)
                val id = CampaignId("party-$n-$first")
                table.start(id, company)
                assertEquals(company, table.read(id).group)
                assertEquals(StoryRole.ARCHITECT to trialJson.writeValueAsString(company), calls.last())
            }
        }
        assertEquals(10, calls.size)
        assertThrows(IllegalArgumentException::class.java) { group(3, 4) }
        assertThrows(IllegalArgumentException::class.java) { group(5, 1) }
    }

    @Test
    fun restartDoesNotAskForAnotherArchitectOrForgetARefusal() {
        useStore { db ->
            val table = EveningTable(db, pin, port())
            table.start(base, group)
            table.play(base, 0, playerLine("p3", "/отказ 1"), true)
        }
        useStore { db ->
            val table = EveningTable(db, pin, port())
            repeat(7) { table.play(base, it + 1L, free, true) }
            val history = table.read(base).history
            assertEquals(8, history.size)
            assertEquals("p3", history.first().hero.seat)
            assertEquals(StoryRole.GM, calls.last().first)
            val request = trialJson.readTree(calls.last().second)
            assertEquals(6, request.path("recent").size())
            assertEquals("DECLINE", request.path("lastDecisions").path("p3").path("CENTRAL").asText())
            assertEquals(free.words, request.path("current").path("words").asText())
            table.play(base, 8, playerLine("p1", "/беру 2"), true)
            assertEquals(MoveKind.FOLLOW, table.read(base).progress().getValue("p1")[ThreadName.SIDE])
        }
    }

    @Test
    fun onlyAnExplicitHeroDecisionCanReopenAThread() = useStore { db ->
        val table = EveningTable(db, pin, port())
        table.start(base, group)
        table.play(base, 0, playerLine("p1", "/отказ 2"), true)
        table.play(base, 1, free, true)
        assertEquals(MoveKind.DECLINE, table.read(base).progress().getValue("p1")[ThreadName.SIDE])
        table.play(base, 2, playerLine("p2", "/беру 2"), true)
        assertEquals(MoveKind.DECLINE, table.read(base).progress().getValue("p1")[ThreadName.SIDE])
        assertEquals(MoveKind.FOLLOW, table.read(base).progress().getValue("p2")[ThreadName.SIDE])
        table.play(base, 3, playerLine("p1", "/беру 2"), true)
        assertEquals(MoveKind.FOLLOW, table.read(base).progress().getValue("p1")[ThreadName.SIDE])
    }

    @Test
    fun questionsClarificationsAndMissingRulesHaveNoWritePath() = useStore { db ->
        val initial = EveningTable(db, pin, port()).start(base, group)
        listOf(NarrationKind.ASK, NarrationKind.RULE, NarrationKind.ANSWER).forEach { kind ->
            val table = EveningTable(db, pin, port(Narration(kind, "Уточните", "")))
            table.play(base, 0, playerLine("p1", "/вопрос Где мы?"), false)
            table.play(base, 0, free, true)
            assertEquals(initial, table.read(base))
        }
        val table = EveningTable(db, pin, port())
        assertThrows(IllegalArgumentException::class.java) { table.play(base, 0, playerLine("p1", "/вопрос Что?"), true) }
        assertEquals(initial, table.read(base))
    }

    @Test
    fun refusalWrongSeatStaleRetryAndSecondStartNeverCallModel() = useStore { db ->
        val table = EveningTable(db, pin, port())
        table.start(base, group)
        assertNull(table.play(base, 0, free, false))
        assertThrows(IllegalArgumentException::class.java) { table.start(base, group(1, 1)) }
        assertThrows(IllegalArgumentException::class.java) { table.play(base, 0, free.copy(seat = "p4"), true) }
        table.play(base, 0, free, true)
        assertThrows(IllegalArgumentException::class.java) { table.play(base, 0, free, true) }
        assertEquals(2, calls.size)
        assertEquals(1, table.read(base).history.size)
    }

    @Test
    fun unavailableModelCannotTransferAuthorityToAPlayer() = useStore { db ->
        val offline = EveningTable(db, pin) { _, _ -> error("offline") }
        assertThrows(IllegalStateException::class.java) { offline.start(base, group) }
        assertNull(db.load(base))
        val initial = EveningTable(db, pin, port()).start(base, group)
        assertThrows(IllegalStateException::class.java) { offline.play(base, 0, free, true) }
        assertEquals(initial, offline.read(base))
        assertThrows(IllegalArgumentException::class.java) { playerLine("p2", "/gm") }
    }

    @Test
    fun outputCannotSelectHeroOrGrantLoot() = useStore { db ->
        val table = EveningTable(db, pin, port())
        table.start(base, group)
        val text = trialJson.writeValueAsString(scene)
        listOf(
            """{"seat":"p3","hp":10,${text.drop(1)}""",
            text + text,
            """{"kind":"SCENE","reply":"abc"}""",
            text.replace("Заходите!", "\\u001b"),
            text.replace("\"Заходите!\"", "55"),
        ).forEach { malformed ->
            val unsafe = EveningTable(db, pin) { _, _ -> malformed }
            assertTrue(runCatching { unsafe.play(base, 0, free, true) }.isFailure)
        }
        assertTrue(table.read(base).history.isEmpty())
    }
}
