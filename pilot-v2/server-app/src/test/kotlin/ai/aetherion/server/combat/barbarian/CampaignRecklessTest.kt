package ai.aetherion.server

import ai.aetherion.rules.Pool
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

internal class CampaignRecklessTest : CampaignRecklessFixture() {
    @ParameterizedTest
    @CsvSource("RECKLESS_STRIKE,false,0", "RECKLESS_WEAPON,true,8", "RECKLESS_WEAPON_2H,true,10")
    fun firstStrengthAttackUsesAdvantageAndOnlyItsOrdinaryAction(key: String, armed: Boolean, damageDie: Int) {
        prepareReckless(weapon = if (armed) "weapon:longsword" else null)
        strikeBattle()
        assertTrue(key in legal())
        assertFalse(battle().containsKey("reckless"))
        val equipped = run()["equippedWeapon"]
        val rolls = listOf(1, 12) + if (armed) listOf(1) else emptyList()
        val dice = listOf(20, 20) + if (armed) listOf(damageDie) else emptyList()
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to key))
        val after = hit(key, rolls, 2, dice)
        assertEquals(true, battle(after)["reckless"])
        assertEquals("RECKLESS_ATTACK", after["actionTerm"])
        assertEquals(equipped, after["equippedWeapon"])
        assertEquals(0, left(Pool.ACTION, after))
        assertEquals(1, left(Pool.BONUS_ACTION, after))
        assertEquals(1, left(Pool.REACTION, after))
        assertFalse(legal(after).any { it.toString().startsWith("RECKLESS_") })
        assertRetryAndStale(command, after)
        assertRejected(mapOf("order" to key))
    }

    @Test
    fun enemyAttackHasAdvantageUntilNextOwnTurnAndProjectionFollowsTheActiveSeat() {
        prepareReckless()
        strikeBattle()
        hit("RECKLESS_STRIKE", listOf(1, 12), 2, listOf(20, 20))
        val enemyTurn = order("END_TURN")
        assertEquals("p1", enemyTurn["seat"])
        assertEquals("npc", battle(enemyTurn)["next"])
        assertEquals(true, battle(enemyTurn)["reckless"])
        assertFalse(legal(enemyTurn).any { it.toString().startsWith("RECKLESS_") })
        faces.addAll(listOf(1, 19))
        val counter = npc("STRIKE")
        assertEquals(true, battle(counter)["hit"])
        assertEquals(listOf(20, 20), sides())
        assertEquals(counter, run())
        val returned = npc("END_TURN")
        assertFalse(battle(returned).containsKey("reckless"))
        assertTrue("RECKLESS_STRIKE" in legal(returned))
        miss("STRIKE").also {
            assertFalse(battle(it).containsKey("reckless"))
        }
        order("END_TURN")
        faces.add(1)
        val ordinaryCounter = npc("STRIKE")
        assertEquals(false, battle(ordinaryCounter)["hit"])
        assertEquals(listOf(20), sides())
        assertEquals(ordinaryCounter, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun dexterityWeaponGetsNoAdvantageButStillExposesTheBarbarianToEnemyAdvantage() {
        prepareReckless(weapon = "weapon:dagger", ability = "DEX")
        strikeBattle()
        val after = hit("RECKLESS_WEAPON", listOf(12, 1), 3, listOf(20, 4))
        assertEquals(true, battle(after)["reckless"])
        order("END_TURN")
        faces.addAll(listOf(1, 19))
        val counter = npc("STRIKE")
        assertEquals(listOf(20, 20), sides())
        assertEquals(true, battle(counter)["hit"])
        assertEquals(counter, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun laterStrengthOpportunityAttackStillHasAdvantageUntilTheNextOwnTurn() {
        prepareReckless()
        strikeBattle()
        hit("RECKLESS_STRIKE", listOf(1, 12), 2, listOf(20, 20))
        order("END_TURN")
        val paused = npc("RETREAT")
        assertTrue(battle(paused)["reaction"] as Boolean)
        val command = cmd(CampaignVerb.REACT, mapOf("accept" to true))
        faces.addAll(listOf(1, 12))
        val after = send(CampaignVerb.REACT, mapOf("accept" to true))
        assertEquals(true, battle(after)["hit"])
        assertEquals(2, battle(after)["damage"])
        assertEquals(listOf(20, 20), sides())
        assertEquals(0, left(Pool.REACTION, after))
        assertEquals(after, run(command))
        assertEquals(after, run())
        saved()
        assertTrue(faces.isEmpty())
    }

    @Test
    fun activatingRageBeforeTheFirstRollStillAllowsRecklessAttack() {
        prepareReckless()
        strikeBattle()
        val raging = order("RAGE")
        assertEquals("RAGE", raging["actionTerm"])
        assertTrue("RECKLESS_STRIKE" in legal(raging))
        assertFalse(battle(raging).containsKey("reckless"))
        hit("RECKLESS_STRIKE", listOf(1, 12), 4, listOf(20, 20))
        assertEquals(0, left(Pool.BONUS_ACTION))
        assertEquals(1, left(Pool.RAGE))
    }
}

internal class RecklessGuardTest : CampaignRecklessFixture() {
    @ParameterizedTest
    @CsvSource("BARBARIAN,false", "FIGHTER,true", "MONK,true")
    fun levelOneAndOtherClassesRejectAllRecklessOrdersWithoutAnyMutation(basis: ClassBasis, veteran: Boolean) {
        prepareReckless(basis = basis, veteran = veteran, weapon = "weapon:longsword")
        strikeBattle()
        assertFalse(legal().any { it.toString().startsWith("RECKLESS_") })
        listOf("RECKLESS_STRIKE", "RECKLESS_WEAPON", "RECKLESS_WEAPON_2H").forEach {
            assertRejected(mapOf("order" to it))
        }
    }

    @Test
    fun forgedKeysCannotTurnMovementDefenseOrReactionIntoARecklessAttack() {
        prepareReckless()
        strikeBattle()
        listOf("RECKLESS_END_TURN", "RECKLESS_DODGE", "RECKLESS_ACCEPT", "RECKLESS_WEAPON", "RECKLESS_STRIKE:p1").forEach {
            assertRejected(mapOf("order" to it))
        }
        miss("STRIKE")
        assertRejected(mapOf("order" to "RECKLESS_STRIKE"))
        assertFalse(battle().containsKey("reckless"))
    }
}

/** Commands reopen the real SQLite store and dispatcher; saved() also restores the chronicle. */
internal abstract class CampaignRecklessFixture : CampaignMonkStrikeFixture() {
    protected fun prepareReckless(
        party: Boolean = false,
        veteran: Boolean = true,
        basis: ClassBasis = ClassBasis.BARBARIAN,
        weapon: String? = null,
        ability: String = "STR",
        mastery: Boolean = false,
    ) {
        val heroes = draft(if (party) 2 else 1).heroes.map {
            it.copy(basis = if (it.seat == "p1") basis else ClassBasis.FIGHTER)
        }
        val terms = WorldTerms(
            "RU",
            mapOf("RAGE" to "Рёв лавины", "RECKLESS_ATTACK" to "Шаг по тонкому льду"),
            appearances = mapOf("RAGE" to "В горах нарастает гул.", "RECKLESS_ATTACK" to "Ледяная корка трещит под ногами."),
        )
        send(CampaignVerb.CREATE, Company("p1", "Застава у ледяного моста", heroes, worldTerms = terms))
        send(CampaignVerb.ACCEPT)
        heroes.forEach { hero ->
            selectRecklessSeat(hero.seat)
            submitRecklessSheet(hero, weapon, ability, mastery)
        }
        selectRecklessSeat("p1")
        if (veteran) advanceRecklessHero()
        growthScene = false
    }

    private fun selectRecklessSeat(seat: String) {
        if (who == seat) return
        send(CampaignVerb.PASS, mapOf("next" to seat))
        reveal(seat)
    }

    private fun submitRecklessSheet(hero: TrialHero, weapon: String?, ability: String, mastery: Boolean) {
        val sheet = characterInput(hero.basis).copy(armor = null, shield = false, strength = 12, dexterity = 14, constitution = 16)
        val input = trialJson.valueToTree<ObjectNode>(sheet)
        if (hero.seat == "p1" && weapon != null) {
            input.put("weapon", weapon).put("weaponAbility", ability)
            if (mastery) input.putArray("masteries").add(weapon)
        }
        send(CampaignVerb.SHEET, input)
    }

    private fun advanceRecklessHero() {
        say("Подниму флаг и открою проход беженцам.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(2, section(run(), "growth")["level"])
    }
}
