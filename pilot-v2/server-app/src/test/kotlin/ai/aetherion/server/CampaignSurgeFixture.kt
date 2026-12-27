package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows

internal abstract class CampaignSurgeFixture : PartyTacticsFixture() {
    protected var growthScene = true
    protected var resting = false
    protected var willing = false
    protected val modelCalls = mutableListOf<StoryRole>()
    override val gm = StoryPort { role, context ->
        modelCalls.add(role)
        val tree = if (role == StoryRole.TACTIC) trialJson.readTree(context) else null
        when {
            role == StoryRole.ADVANCEMENT -> """{"event":1}"""
            growthScene && role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            growthScene && role == StoryRole.GM -> trialJson.writeValueAsString(
                SceneOffer("SCENE", "Поднят флаг.", "Лодочник открыл проход беженцам."),
            )
            resting && role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("SHORT", ""))
            tree?.has("influence") == true -> trialJson.writeValueAsString(
                mapOf(
                    "attitude" to "INDIFFERENT",
                    "reception" to if (willing) "WILLING" else "HESITANT",
                    "skill" to "PERSUASION",
                    "repeat" to "NEW",
                ),
            )
            tree?.has("parleyVoice") == true -> trialJson.writeValueAsString(
                mapOf("onAgreement" to "Покажу документы.", "onRefusal" to "Не покажу документы."),
            )
            else -> super.gm.propose(role, context)
        }
    }

    protected fun prepare(party: Boolean = false, veteran: Boolean = true, bard: Boolean = false) {
        assemble(if (party) 2 else 1, cast = bard)
        if (veteran) {
            say("Подниму флаг и открою проход беженцам.")
            send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
            send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
            assertEquals(2, section(run(), "growth")["level"])
        }
        growthScene = false
        beginBattle(party)
    }

    protected fun beginBattle(party: Boolean = false) {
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
    }

    protected fun order(key: String) = send(CampaignVerb.BATTLE, mapOf("order" to key))

    protected fun section(view: Map<String, Any?>, key: String) = requireNotNull(view[key] as? Map<*, *>) { key }

    protected fun legal(view: Map<String, Any?> = run()) = section(view, "battle")["legal"] as List<*>

    protected fun projected(key: String, view: Map<String, Any?> = run()) =
        (section(view, "runtime")["resources"] as List<*>).map { it as Map<*, *> }.single { it["pool"] == key }

    protected fun stock(view: Map<String, Any?> = run()) = projected("ACTION_SURGE", view)

    protected fun storedStock() = saved().actor().resources.singleOrNull { it.pool.name == "ACTION_SURGE" }

    protected fun assertRejected(input: Any = mapOf("order" to "ACTION_SURGE")) {
        val before = saved()
        val view = run()
        val calls = modelCalls.toList()
        val dice = faces.toList()
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, input) }
        assertEquals(before, saved())
        assertEquals(view, run())
        assertEquals(calls, modelCalls)
        assertEquals(dice, faces.toList())
    }
}
