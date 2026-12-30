package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals

internal abstract class CampaignBonusMovementFixture : CampaignSurgeFixture() {
    protected fun prepareMotion(basis: ClassBasis, party: Boolean = false, veteran: Boolean = true) {
        val members = draft(if (party) 2 else 1).heroes.map { it.copy(basis = if (it.seat == "p1") basis else ClassBasis.FIGHTER) }
        send(CampaignVerb.CREATE, Company("p1", "Другая гавань", members))
        send(CampaignVerb.ACCEPT)
        members.forEach { hero ->
            if (who != hero.seat) {
                send(CampaignVerb.PASS, mapOf("next" to hero.seat))
                reveal(hero.seat)
            }
            send(CampaignVerb.SHEET, characterInput(hero.basis).copy(armor = null, shield = false, dexterity = 10))
        }
        if (who != "p1") {
            send(CampaignVerb.PASS, mapOf("next" to "p1"))
            reveal("p1")
        }
        if (veteran) {
            say("Подниму флаг и открою проход беженцам.")
            send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
            send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
            assertEquals(2, section(run(), "growth")["level"])
        }
        growthScene = false
        beginBattle(party)
    }

    protected fun battle(view: Map<String, Any?> = run()) = section(view, "battle")
    protected fun left(pool: Pool, view: Map<String, Any?> = run()) = projected(pool.name, view)["left"]
    protected fun movement(view: Map<String, Any?> = run()) = (battle(view)["movementLeft"] as Number).toDouble()
}
