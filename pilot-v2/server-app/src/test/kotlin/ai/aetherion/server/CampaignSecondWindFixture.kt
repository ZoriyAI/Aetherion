package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignEvent
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertThrows

internal open class CampaignSecondWindFixture : CampaignRuntimeFixture() {
    protected var checking = false
    protected var difficulty = 10
    protected val modelCalls = mutableListOf<StoryRole>()

    init {
        reply = "NONE"
    }

    override val gm = StoryPort { role, context ->
        modelCalls.add(role)
        when (role) {
            StoryRole.ADVANCEMENT -> """{"event":1}"""
            StoryRole.GM -> trialJson.writeValueAsString(
                SceneOffer(
                    if (checking) "RULE" else "SCENE",
                    if (checking) "Исход проверки ещё неизвестен." else "У причала поднят сигнальный флаг.",
                    if (checking) "" else "Лодочник заметил сигнал и открыл проход.",
                ),
            )
            StoryRole.CHECK -> trialJson.writeValueAsString(
                mapOf(
                    "skill" to "ARCANA",
                    "ability" to "INT",
                    "dc" to difficulty.toString(),
                    "onSuccess" to "Скрытая закономерность обнаружена.",
                    "onFailure" to "Закономерность осталась непонятной.",
                ),
            )
            else -> super.gm.propose(role, context)
        }
    }

    protected fun launchVeteran() {
        launch()
        say("Подниму сигнальный флаг у причала.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(2, (run()["growth"] as Map<*, *>)["level"])
    }

    protected fun beginCheck(dc: Int = 10): CampaignSessionV2 {
        checking = true
        difficulty = dc
        say("Изучу неизвестные знаки на накладной.")
        return saved().also { assertNotNull(it.base.plan) }
    }

    protected fun wind() = send(CampaignVerb.valueOf("SECOND_WIND"))

    protected fun mind(use: Boolean) = send(CampaignVerb.valueOf("TACTICAL_MIND"), mapOf("use" to use))

    protected fun saved(): CampaignSessionV2 {
        var state: CampaignSessionV2? = null
        useStore { state = trialJson.readValue(requireNotNull(it.load(base)).payload, CampaignSessionV2::class.java) }
        return requireNotNull(state)
    }

    protected fun history(): List<CampaignEvent> {
        var events = emptyList<CampaignEvent>()
        useStore { events = it.history(base, 0L, revision) }
        return events
    }

    protected fun assertHistoryRestores() = assertEquals(saved(), CampaignChronicle.restore(history()))

    protected fun storedWind() = saved().actor().resources.singleOrNull { it.pool == Pool.SECOND_WIND }

    protected fun projectedWind(view: Map<String, Any?> = run()): Map<*, *> =
        ((view["runtime"] as Map<*, *>)["resources"] as List<*>).map { it as Map<*, *> }
            .single { it["pool"] == "SECOND_WIND" }

    protected fun assertRejected(verb: CampaignVerb, input: Any = emptyMap<String, String>()) {
        val before = saved()
        val events = history()
        val calls = modelCalls.toList()
        val queued = faces.toList()
        assertThrows(IllegalArgumentException::class.java) { send(verb, input) }
        assertEquals(before, saved())
        assertEquals(events, history())
        assertEquals(calls, modelCalls)
        assertEquals(queued, faces.toList())
    }
}
