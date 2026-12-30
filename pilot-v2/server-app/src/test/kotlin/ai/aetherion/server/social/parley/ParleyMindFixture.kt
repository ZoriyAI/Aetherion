package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows

internal abstract class ParleyMindFixture : PartyTacticsFixture() {
    protected var readiness = "HESITANT"
    protected val modelCalls = mutableListOf<StoryRole>()
    protected val request = "Дина, дай нам проверить бумаги."
    protected val agreement = "Согласна, покажу бумаги при свидетелях."
    protected val refusal = "Отказываюсь показывать бумаги."
    private var growthScene = true
    override val gm = StoryPort { role, context ->
        modelCalls.add(role)
        val tree = if (role == StoryRole.TACTIC) trialJson.readTree(context) else null
        when {
            role == StoryRole.ADVANCEMENT -> """{"event":1}"""
            growthScene && role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            growthScene && role == StoryRole.GM -> trialJson.writeValueAsString(
                SceneOffer("SCENE", "Сигнальный флаг поднят.", "Лодочник открыл проход беженцам."),
            )
            tree?.has("influence") == true -> trialJson.writeValueAsString(
                mapOf("attitude" to "INDIFFERENT", "reception" to readiness, "skill" to "PERSUASION", "repeat" to "NEW"),
            )
            tree?.has("parleyVoice") == true -> trialJson.writeValueAsString(
                mapOf("onAgreement" to agreement, "onRefusal" to refusal),
            )
            else -> super.gm.propose(role, context)
        }
    }

    protected fun veteranBattle(party: Boolean = false, peace: Boolean = false) {
        assemble(if (party) 2 else 1)
        say("Подниму флаг и открою проход беженцам.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(2, section(run(), "growth")["level"])
        growthScene = false
        if (party) {
            invite()
            reveal("p2")
            faces.addAll(listOf(20, 10, 1))
            join()
            reveal("p1")
        } else {
            say("Вызываю Дину на поединок")
            faces.addAll(listOf(19, 2))
            send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        }
        action = "${if (peace) "PEACE" else "PARLEY"}:resident:opening"
    }

    protected fun pauseMind(words: String = request): Map<String, Any?> {
        say(words)
        faces.add(10)
        val paused = send(CampaignVerb.CONFIRM)
        assertNotNull(paused["parleyMind"], "A failed level-2 fighter Influence check must await its owner")
        return paused
    }

    protected fun mind(use: Boolean) = send(CampaignVerb.TACTICAL_MIND, mapOf("use" to use))

    protected fun section(view: Map<String, Any?>, key: String) = requireNotNull(view[key] as? Map<*, *>) { key }

    protected fun pool(view: Map<String, Any?>, key: String): Any? =
        (section(view, "runtime")["resources"] as List<*>).map { it as Map<*, *> }
            .single { it["pool"] == key }["left"]

    protected fun assertPrivateWindow(view: Map<String, Any?>) {
        val window = section(view, "parleyMind")
        assertEquals(setOf("roll", "dice", "total", "dc", "skill", "person", "words", "ceasefire"), window.keys)
        assertEquals(10, window["roll"])
        assertEquals(listOf(10), window["dice"])
        assertEquals(9, window["total"])
        assertEquals(15, window["dc"])
        assertEquals("PERSUASION", window["skill"])
        assertEquals("Дина", window["person"])
        listOf("battle", "parley", "pending", "plan").forEach { assertNull(view[it]) }
        assertFalse(view.toString().contains(agreement))
        assertFalse(view.toString().contains(refusal))
    }

    protected fun assertRejected(verb: CampaignVerb, input: Any = emptyMap<String, String>()) {
        val before = saved()
        val view = run()
        val calls = modelCalls.toList()
        val dice = faces.toList()
        assertThrows(IllegalArgumentException::class.java) { send(verb, input) }
        assertEquals(before, saved())
        assertEquals(view, run())
        assertEquals(calls, modelCalls)
        assertEquals(dice, faces.toList())
    }
}
