package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.HeroArmor
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue

/** Every inherited command reopens SQLite, catalog and dispatcher, then checks chronicle restoration. */
internal abstract class CampaignMonkStrikeFixture : CampaignBonusMovementFixture() {
    protected fun prepareStrikes(
        party: Boolean = false,
        veteran: Boolean = true,
        basis: ClassBasis = ClassBasis.MONK,
        weapon: String? = null,
        shield: Boolean = false,
        armor: HeroArmor? = null,
    ) {
        val members = draft(if (party) 2 else 1).heroes.map { it.copy(basis = if (it.seat == "p1") basis else ClassBasis.FIGHTER) }
        send(CampaignVerb.CREATE, Company("p1", "Площадь воздушных караванов", members))
        send(CampaignVerb.ACCEPT)
        members.forEach { hero ->
            if (who != hero.seat) {
                send(CampaignVerb.PASS, mapOf("next" to hero.seat))
                reveal(hero.seat)
            }
            val sheet = characterInput(hero.basis).copy(armor = armor, shield = shield, strength = 12, dexterity = 14)
            val input = trialJson.valueToTree<ObjectNode>(sheet)
            if (weapon != null && hero.seat == "p1") input.put("weapon", weapon).put("weaponAbility", "STR")
            send(CampaignVerb.SHEET, input)
        }
        if (who != "p1") {
            send(CampaignVerb.PASS, mapOf("next" to "p1"))
            reveal("p1")
        }
        if (veteran) advanceStriker()
        growthScene = false
    }

    private fun advanceStriker() {
        say("Подниму флаг и открою проход беженцам.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(2, section(run(), "growth")["level"])
    }

    protected fun strikeBattle(party: Boolean = false, npcFirst: Boolean = false, second: Boolean = false) {
        when {
            party -> beginStrikeParty(npcFirst, second)
            second -> {
                faces.addAll(if (npcFirst) listOf(1, 18) else listOf(18, 1))
                invite("resident:second")
            }
            else -> {
                say("Вызываю Дину на поединок")
                faces.addAll(if (npcFirst) listOf(1, 20) else listOf(20, 1))
                send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
            }
        }
    }

    private fun beginStrikeParty(npcFirst: Boolean, second: Boolean) {
        invite(*if (second) arrayOf("resident:second") else emptyArray())
        reveal("p2")
        faces.addAll(if (npcFirst) listOf(1, 10, 20) else listOf(20, 10, 1))
        join()
        if (!npcFirst) reveal("p1")
    }

    protected fun sides(): List<Int> {
        val game = saved()
        return game.party?.decisions?.last()?.rolls?.map { it.sides }
            ?: requireNotNull(game.battle).decisions.last().rolls.map { it.sides }
    }

    protected fun hit(key: String, rolls: List<Int>, damage: Int, expectedSides: List<Int>) =
        strike(key, rolls, damage, expectedSides, expectedHit = true)

    protected fun miss(key: String) = strike(key, listOf(1), 0, listOf(20), expectedHit = false)

    private fun strike(key: String, rolls: List<Int>, damage: Int, expectedSides: List<Int>, expectedHit: Boolean): Map<String, Any?> {
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to key))
        faces.addAll(rolls)
        val after = order(key)
        assertEquals(expectedHit, battle(after)["hit"])
        assertEquals(damage, battle(after)["damage"])
        assertEquals(expectedSides, sides())
        assertEquals(after, run(command))
        assertEquals(after, run())
        assertTrue(faces.isEmpty())
        return after
    }

    protected fun rejectReaction(input: Any) {
        val before = saved()
        val view = run()
        val queue = faces.toList()
        val calls = modelCalls.toList()
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REACT, input) }
        assertEquals(before, saved())
        assertEquals(view, run())
        assertEquals(queue, faces.toList())
        assertEquals(calls, modelCalls)
    }

    protected fun assertRetryAndStale(command: CampaignCommand, after: Map<String, Any?>) {
        val before = saved()
        assertEquals(after, run(command))
        assertThrows(StorageFailure.Conflict::class.java) {
            run(command.copy(input = trialJson.valueToTree(mapOf("order" to "FOLLOW_DEX_DIE"))))
        }
        assertThrows(StorageFailure.Conflict::class.java) { run(cmd(CampaignVerb.BATTLE).copy(expected = command.expected)) }
        assertEquals(before, saved())
        assertEquals(after, run())
        assertTrue(faces.isEmpty())
    }
}
