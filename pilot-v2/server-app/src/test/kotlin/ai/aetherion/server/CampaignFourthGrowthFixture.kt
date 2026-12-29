package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.CharacterSheetDefense
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows

internal open class CampaignFourthGrowthFixture : CampaignPartyFixture() {
    protected var verdict = """{"event":1}"""
    protected var consequence = "Порт снова открыт беженцам."
    protected var publicScene = true
    protected val reviews = mutableListOf<String>()
    override val gm = StoryPort { role, context ->
        when {
            role == StoryRole.ADVANCEMENT -> verdict.also { reviews.add(context) }
            publicScene && role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            publicScene && role == StoryRole.GM ->
                trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Смотритель услышал.", consequence))
            else -> super.gm.propose(role, context)
        }
    }

    protected fun thirdLevelParty(count: Int = 2, strength: Int = 19) {
        val heroes = draft(count).heroes.mapIndexed { index, hero ->
            hero.copy(basis = if (index == 0) ClassBasis.FIGHTER else ClassBasis.BARBARIAN)
        }
        send(CampaignVerb.CREATE, Company("p1", group.premise, heroes))
        send(CampaignVerb.ACCEPT)
        heroes.forEach { hero ->
            visit(hero.seat)
            val input = characterInput(hero.basis).copy(
                strength = if (hero.seat == "p1") strength else 16,
                armor = null,
                shield = false,
                defense = if (hero.basis == ClassBasis.BARBARIAN) CharacterSheetDefense.BARBARIAN else CharacterSheetDefense.STANDARD,
            )
            send(CampaignVerb.SHEET, input)
        }
        visit("p1")
        say("Добиваюсь открытия порта для беженцев.")
        grow("REVIEW")
        heroes.forEach {
            visit(it.seat)
            grow("FIXED")
        }
        visit("p1")
        consequence = "Пленные освобождены и вернулись домой."
        say("Договариваюсь об освобождении пленных.")
        grow("REVIEW")
        heroes.forEach {
            visit(it.seat)
            send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED", "subclass" to HeroSubclass.forClass(it.basis).name))
        }
        visit("p1")
    }

    protected fun thirdMilestone(): Map<String, Any?> {
        consequence = "Часы возвращены владельцам, мастерская снова работает."
        return say("Возвращаю похищенные часы мастерам.")
    }

    protected fun visit(seat: String) {
        if (who != seat) {
            send(CampaignVerb.PASS, mapOf("next" to seat))
            reveal(seat)
        }
    }

    protected fun grow(decision: String, abilities: List<String>? = null): Map<String, Any?> = send(
        CampaignVerb.GROWTH,
        mapOf("decision" to decision) + abilities?.let { mapOf("abilities" to it) }.orEmpty(),
    )

    protected fun fourth(view: Map<String, Any?> = run()): JsonNode =
        trialJson.valueToTree<JsonNode>(view).required("growth").required("fourth")

    protected fun option(abilities: List<String>, view: Map<String, Any?> = run()): JsonNode =
        fourth(view).required("options").single { it.required("abilities").map(JsonNode::textValue) == abilities }

    protected fun receipt(state: CampaignSessionV2 = saved(), seat: String = who): JsonNode =
        trialJson.valueToTree<JsonNode>(state).required("growth").required("gains").required(seat)

    protected fun reject(input: Map<String, Any?>) {
        val before = saved()
        val view = run()
        val queued = faces.toList()
        val calls = reviews.toList()
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.GROWTH, input) }
        assertEquals(before, saved())
        assertEquals(view, run())
        assertEquals(queued, faces.toList())
        assertEquals(calls, reviews)
    }
}
