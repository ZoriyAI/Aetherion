package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignResidentTest : CampaignRuntimeFixture() {
    private var second = "Лев"
    private var proposal = "DUEL_SECOND"
    private var tacticPerson = ""
    private var available = emptyList<String>()
    override val gm = StoryPort { role, context ->
        val json = trialJson.readTree(context)
        when (role) {
            StoryRole.ARCHITECT -> {
                val world = trialJson.readTree(super.gm.propose(role, context)) as ObjectNode
                world.put("secondPerson", second).put("secondNeed", "Вернуть часы")
                    .put("thirdPerson", "Мира").put("thirdNeed", "Найти переводчика").toString()
            }
            StoryRole.ACTIVITY -> {
                available = json.required("activities").map { it.textValue() }
                trialJson.writeValueAsString(ActivityOffer(proposal, ""))
            }
            StoryRole.TACTIC -> {
                tacticPerson = json.required("person").textValue()
                super.gm.propose(role, context)
            }
            else -> super.gm.propose(role, context)
        }
    }

    private fun people(view: Map<String, Any?>) = trialJson.valueToTree<ObjectNode>(view).required("people")

    @Test
    fun draftRollbackRestoresAllResidentsAndAHandoffRevealsNone() {
        val first = send(CampaignVerb.CREATE, group)
        assertEquals(listOf("Дина", "Лев", "Мира"), people(first).map { it["person"].asText() })
        second = "Аня"
        val changed = send(CampaignVerb.EDIT, mapOf("premise" to "Подводный порт"))
        assertEquals("Аня", people(changed)[1]["person"].asText())
        assertEquals(people(first), people(send(CampaignVerb.UNDO)))
        assertEquals(people(first), people(send(CampaignVerb.ACCEPT)))
        val paused = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("revision", "phase", "seat"), paused.keys)
        who = "p2"
        assertEquals(people(first), people(send(CampaignVerb.REVEAL)))
    }

    @Test
    fun duplicateResidentCannotBecomeCanonOrConsumeAnOperation() {
        second = "  дИНА  "
        assertThrows(StorageFailure.Unavailable::class.java) { send(CampaignVerb.CREATE, group) }
        second = "Алла"
        assertEquals(1L, send(CampaignVerb.CREATE, group)["revision"])
    }

    @Test
    fun aMisreadNameOrSeveralNamesPromptForClarificationWithoutStartingOrChoosingForTheHero() {
        launch()
        proposal = "DUEL_OPENING"
        val wrong = say("Начинаю поединок. Мой противник — лЕв!")
        assertEquals(listOf("SHORT", "HIRE_SECOND", "LONG", "AID_SECOND", "DUEL_SECOND"), available)
        assertEquals("ASK", trialJson.valueToTree<ObjectNode>(wrong).required("answer").required("kind").asText())
        assertEquals(null, wrong["activity"])
        val several = say("Хочу сразиться. Здесь Дина и Мира.")
        assertEquals(null, several["activity"])
        assertEquals(null, several["battle"])
        assertEquals(several, run())
        assertTrue(faces.isEmpty())
        start("DUEL_THIRD", "Мира")
    }

    private fun start(kind: String, target: String) {
        proposal = kind
        val offer = say("Вызываю на поединок. Моя цель — $target")
        assertEquals(target, (offer["activity"] as Map<*, *>)["person"])
        assertEquals(offer, run())
        faces.addAll(listOf(20, 1))
        val view = send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        assertEquals(target, (view["battle"] as Map<*, *>)["person"])
    }

    private fun stop() {
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        action = "TRUCE"
        send(CampaignVerb.NPC_STEP)
    }

    @Test
    fun onlyTheNamedResidentIsWoundedAndRemembersTheEncounter() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        val input = trialJson.valueToTree<ObjectNode>(sheet.copy(strength = 10))
        send(CampaignVerb.SHEET, input.put("weapon", "weapon:longsword").put("weaponAbility", "STR"))
        start("DUEL_SECOND", "Лев")
        faces.addAll(listOf(15, 3))
        send(CampaignVerb.BATTLE, mapOf("order" to "WEAPON"))
        stop()
        assertEquals("Лев", tacticPerson)
        assertEquals(listOf(false, true, false), people(run()).map { it["wounded"].booleanValue() })
        start("DUEL_THIRD", "Мира")
        stop()
        assertEquals("Мира", tacticPerson)
        start("DUEL_SECOND", "Лев")
        faces.add(18)
        val end = send(CampaignVerb.BATTLE, mapOf("order" to "STRIKE"))
        assertEquals("NPC_DOWN", (end["battle"] as Map<*, *>)["outcome"])
        assertEquals(listOf(false, true, false), people(run()).map { it["down"].booleanValue() })
        assertThrows(StorageFailure.Unavailable::class.java) { say("Атакую снова") }
        assertEquals(listOf("SHORT", "HIRE_CLARIFY", "LONG", "AID_OPENING", "DUEL_OPENING", "AID_THIRD", "DUEL_THIRD"), available)
        assertEquals(end, run())
        assertFalse(trialJson.writeValueAsString(end).contains("fought"))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun cancelDoesNotBindANewTargetAndFallbackIsNeverTheFirstPerson() {
        launch()
        say("Вызываю Льва")
        val cleared = send(CampaignVerb.CANCEL)
        proposal = "DUEL"
        assertThrows(StorageFailure.Unavailable::class.java) { say("Хочу сразиться") }
        assertEquals(cleared, run())
        start("DUEL_THIRD", "Мира")
    }
}

internal class CampaignV3ReadTest : CampaignRuntimeFixture() {
    @Test
    fun v3ReactionIsNotRerolledOrRewrittenUntilTheReply() {
        launch()
        reply = "DUEL"
        say("Бой с Диной")
        faces.addAll(listOf(1, 19))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val expected = send(CampaignVerb.NPC_STEP)
        val old = CampaignId("old-reaction")
        useStore { store ->
            val original = requireNotNull(store.load(base))
            val root = trialJson.readTree(original.payload) as ObjectNode
            root.remove("prepared")
            root.set<ObjectNode>("resident", root.remove("residents").path("memories").path("OPENING").required("health"))
            (root.required("battle") as ObjectNode).remove("opponent")
            val legacy = original.copy(campaignId = old, engineVersion = "campaign-v3", payload = root.toString())
            store.transaction { it.save(legacy, null) }
        }
        assertEquals(expected, run(id = old))
        useStore { assertEquals("campaign-v3", it.load(old)?.engineVersion) }
        val decline = cmd(CampaignVerb.REACT, mapOf("accept" to false))
        val after = run(decline, old)
        assertEquals(10, (after["battle"] as Map<*, *>)["distance"])
        assertEquals(after, run(decline, old))
        useStore { assertEquals("campaign-v5", it.load(old)?.engineVersion) }
        assertTrue(faces.isEmpty())
    }
}
