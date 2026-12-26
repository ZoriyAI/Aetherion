package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals

internal open class CampaignPartyFixture : CampaignRuntimeFixture() {
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ARCHITECT -> {
                val world = trialJson.readTree(super.gm.propose(role, context)) as ObjectNode
                world.put("secondPerson", "Лев").put("secondNeed", "Вернуть часы")
                    .put("thirdPerson", "Мира").put("thirdNeed", "Найти ключ").toString()
            }
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("DUEL_OPENING", ""))
            else -> super.gm.propose(role, context)
        }
    }

    protected fun assemble(count: Int = 2, cast: Boolean = false, starter: String = "p1", strength: Int = 10) {
        val members = draft(count).heroes.map { it.copy(basis = if (cast && it.seat == "p1") ClassBasis.BARD else ClassBasis.FIGHTER) }
        who = starter
        send(CampaignVerb.CREATE, Company(starter, group.premise, members))
        send(CampaignVerb.ACCEPT)
        members.forEach {
            if (who != it.seat) {
                send(CampaignVerb.PASS, mapOf("next" to it.seat))
                reveal(it.seat)
            }
            if (it.basis == ClassBasis.BARD) {
                val bard = characterInput(ClassBasis.BARD).copy(armor = null, shield = false, charisma = 16)
                send(CampaignVerb.SHEET, trialJson.valueToTree<ObjectNode>(bard).put("preparedCureWounds", true))
            } else {
                send(CampaignVerb.SHEET, sheet.copy(strength = strength))
            }
        }
        if (who != starter) {
            send(CampaignVerb.PASS, mapOf("next" to starter))
            reveal(starter)
        }
    }

    protected fun reveal(seat: String): Map<String, Any?> {
        val curtain = run()
        assertEquals(setOf("phase", "revision", "seat"), curtain.keys)
        assertEquals(seat, curtain["seat"])
        who = seat
        return send(CampaignVerb.REVEAL)
    }

    protected fun invite(vararg targets: String): Map<String, Any?> {
        say("Вызываю Дину на поединок")
        return send(CampaignVerb.CONFIRM, mapOf("speed" to 30, "opponents" to listOf("resident:opening") + targets))
    }

    protected fun join() = send(CampaignVerb.CONFIRM, mapOf("join" to true, "speed" to 30))

    protected fun npc(key: String): Map<String, Any?> {
        action = key
        return send(CampaignVerb.NPC_STEP)
    }

    protected fun saved(): CampaignSessionV2 {
        var state: CampaignSessionV2? = null
        useStore {
            state = trialJson.readValue(requireNotNull(it.load(base)).payload, CampaignSessionV2::class.java)
            assertEquals(state, CampaignChronicle.restore(it.history(base, 0L, revision)))
        }
        return requireNotNull(state)
    }
}
