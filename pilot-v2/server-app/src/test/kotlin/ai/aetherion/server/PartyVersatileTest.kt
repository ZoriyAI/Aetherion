package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.Condition
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyVersatileTest : PartyWeaponMasteryFixture() {
    private fun equipped(kind: String, shield: Boolean = false, trained: Boolean = true): CharacterSheet {
        val held = HeldWeapon("p1", "item:" + "d".repeat(32), "weapon:$kind", "STR")
        return characterInput(ClassBasis.FIGHTER).copy(strength = 16, dexterity = 10, shield = shield).build(
            TrialHero("p1", "Another participant", ClassBasis.FIGHTER, "Unrelated world"),
            HeroArmorTable.load(catalog),
            held,
            trainedWeapons = if (trained) setOf(held.id) else emptySet(),
        )
    }

    private fun motion(sheet: CharacterSheet) = PartyBattleMovement(mapOf(sheet.hero to sheet, ally.hero to ally), profile, engine)

    private fun pending(sheet: CharacterSheet): CampaignBattleFrame {
        val initial = frame(sheet).withUnit(firstResident) { temporary(it, 30) }
        return motion(sheet).move(initial.copy(order = initial.order.copy(index = 2)), BattleOrder.RETREAT, sheet.hero)
    }

    @Test
    fun ordinaryTwoHandedStrikeAndEveryAdmittedRiderUseTheSelectedDie() {
        for ((kind, order, sides) in listOf(
            Triple("longsword", "SAP", 10),
            Triple("battleaxe", "TOPPLE", 10),
            Triple("quarterstaff", "TOPPLE", 8),
            Triple("trident", "TOPPLE", 10),
            Triple("warhammer", "PUSH5", 10),
            Triple("warhammer", "PUSH10", 10),
        )) {
            val sheet = equipped(kind)
            val start = frame(sheet).withUnit(firstResident) { temporary(it, 30) }
            val key = "${order}_2H:${firstResident.raw}"
            assertTrue(key in actions(sheet).legal(start), key)
            assertTrue("WEAPON_2H:${firstResident.raw}" in actions(sheet).legal(start))
            faces.addAll(listOf(15, 2) + if (order == "TOPPLE") listOf(1) else emptyList())
            val before = thrown.size
            val result = actions(sheet).apply(start, key)
            assertEquals(listOf(20, sides) + if (order == "TOPPLE") listOf(20) else emptyList(), thrown.drop(before))
            assertEquals(5, result.damage)
            assertEquals(0, result.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
            if (order == "SAP") assertEquals(WeaponMastery.SAP, result.state.timedMasteries.effects.single().mastery)
            if (order == "TOPPLE") assertTrue(Condition.PRONE in result.state.fighters.getValue(firstResident).conditions)
            if (order == "PUSH5") assertEquals(Point3(10.0, 0.0, 0.0), result.state.fighters.getValue(firstResident).point)
            if (order == "PUSH10") assertEquals(Point3(15.0, 0.0, 0.0), result.state.fighters.getValue(firstResident).point)
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun untrainedMayChooseTheGripWhileShieldNonversatileNpcAndForgedRidersRejectBeforeRolling() {
        val untrained = equipped("longsword", trained = false)
        val initial = frame(untrained)
        assertTrue("WEAPON_2H:${firstResident.raw}" in actions(untrained).legal(initial))
        assertFalse("SAP_2H:${firstResident.raw}" in actions(untrained).legal(initial))
        for (sheet in listOf(equipped("longsword", shield = true), equipped("mace"))) {
            val start = frame(sheet)
            assertFalse(actions(sheet).legal(start).any { it.substringBefore(':').endsWith("_2H") })
            assertThrows(IllegalArgumentException::class.java) { actions(sheet).apply(start, "WEAPON_2H:${firstResident.raw}") }
        }
        val npc = initial.copy(order = initial.order.copy(index = 2))
        assertFalse(actions(untrained).legal(npc).any { it.substringBefore(':').endsWith("_2H") })
        for (key in listOf("SAP_2H:${firstResident.raw}", "WEAPON_2H:${ally.hero.raw}", "WEAPON_2H:unknown")) {
            assertThrows(IllegalArgumentException::class.java) { actions(untrained).apply(initial, key) }
        }
        assertTrue(thrown.isEmpty())
        assertEquals(1, initial.state.fighters.getValue(untrained.hero).resources.getValue(Resource(Pool.ACTION)).left)
        faces.addAll(listOf(15, 2))
        assertEquals(5, actions(untrained).apply(initial, "WEAPON_2H:${firstResident.raw}").damage)
        assertEquals(listOf(20, 10), thrown)
    }

    @Test
    fun twoHandedReactionKeepsSelectedMasteryAndCriticalDiceAndRejectsShield() {
        for ((kind, mastery, sides) in listOf(
            Triple("longsword", WeaponMastery.SAP, 10),
            Triple("quarterstaff", WeaponMastery.TOPPLE, 8),
        )) {
            val sheet = equipped(kind)
            val waiting = pending(sheet)
            val before = thrown.size
            faces.addAll(listOf(20, 2, 3) + if (mastery == WeaponMastery.TOPPLE) listOf(1) else emptyList())
            val result = motion(sheet).answer(waiting, BattleOrder.valueOf("ACCEPT_WEAPON_2H"), mastery)
            assertEquals(8, result.damage)
            assertEquals(listOf(20, sides, sides) + if (mastery == WeaponMastery.TOPPLE) listOf(20) else emptyList(), thrown.drop(before))
            assertEquals(0, result.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.REACTION)).left)
            if (mastery == WeaponMastery.SAP) assertEquals(mastery, result.state.timedMasteries.effects.single().mastery)
            if (mastery == WeaponMastery.TOPPLE) assertTrue(Condition.PRONE in result.state.fighters.getValue(firstResident).conditions)
        }
        val shielded = equipped("longsword", shield = true)
        val waiting = pending(shielded)
        val before = thrown.toList()
        assertThrows(IllegalArgumentException::class.java) {
            motion(shielded).answer(waiting, BattleOrder.valueOf("ACCEPT_WEAPON_2H"), WeaponMastery.SAP)
        }
        assertEquals(before, thrown)
        assertEquals(1, waiting.state.fighters.getValue(shielded.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }
}

internal class PartyVersatileReplayTest : CampaignPartyFixture() {
    private fun prepare(kind: String = "quarterstaff", shield: Boolean = false, trained: Boolean = true) {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        val input = trialJson.valueToTree<ObjectNode>(sheet.copy(strength = 10, dexterity = 10, shield = shield))
            .put("weapon", "weapon:$kind").put("weaponAbility", "STR")
        if (trained) input.putArray("masteries").add("weapon:$kind")
        send(CampaignVerb.SHEET, input)
    }

    @Test
    fun ordinaryTwoHandedChoiceAndOldOneHandedKeyPersistExactDiceAcrossReopenAndRetry() {
        prepare()
        faces.addAll(listOf(18, 1))
        invite("resident:second")
        for ((key, sides) in listOf("WEAPON_2H" to 8, "WEAPON" to 6)) {
            val payload = mapOf("order" to "$key:resident:opening")
            val command = cmd(CampaignVerb.BATTLE, payload)
            faces.addAll(listOf(18, 1))
            val result = send(CampaignVerb.BATTLE, payload)
            assertEquals(result, run(command))
            assertEquals(result, run())
            val decision = requireNotNull(saved().party).decisions.last()
            assertEquals("$key:resident:opening", decision.key)
            assertEquals(listOf(20, sides), decision.rolls.map { it.sides })
            if (key == "WEAPON_2H") {
                send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
                npc("END_TURN")
                npc("END_TURN")
            }
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun twoHandedToppleReactionPersistsExactKeyAndRefusesMalformedClaimsWithoutSpending() {
        prepare()
        faces.addAll(listOf(1, 18))
        invite("resident:second")
        val paused = npc("RETREAT:p1")
        val legal = (paused["battle"] as Map<*, *>)["legal"] as List<*>
        assertTrue("ACCEPT_WEAPON_2H" in legal)
        assertTrue("ACCEPT_TOPPLE_2H" in legal)
        val before = saved()
        for (payload in listOf(
            mapOf("accept" to false, "weapon" to true, "twoHands" to true, "mastery" to "TOPPLE"),
            mapOf("accept" to true, "weapon" to false, "twoHands" to true, "mastery" to "TOPPLE"),
            mapOf("accept" to true, "weapon" to true, "twoHands" to true, "mastery" to "PUSH"),
            mapOf("accept" to true, "weapon" to true, "twoHands" to "true", "mastery" to "TOPPLE"),
            mapOf("accept" to true, "weapon" to true, "twoHands" to false, "mastery" to "TOPPLE"),
        )) {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REACT, payload) }
            assertEquals(before, saved())
            assertEquals(paused, run())
        }
        val payload = mapOf("accept" to true, "weapon" to true, "twoHands" to true, "mastery" to "TOPPLE")
        val command = cmd(CampaignVerb.REACT, payload)
        faces.addAll(listOf(18, 1, 9))
        val result = send(CampaignVerb.REACT, payload)
        assertEquals(result, run(command))
        assertEquals(result, run())
        val decision = requireNotNull(saved().party).decisions.last()
        assertEquals("ACCEPT_TOPPLE_2H", decision.key)
        assertEquals(listOf(20, 8, 20), decision.rolls.map { it.sides })
        assertTrue(faces.isEmpty())
    }

    @Test
    fun shieldPendingWindowExposesOnlyItsLegalChoices() {
        prepare("longsword", shield = true)
        faces.addAll(listOf(1, 18))
        invite("resident:second")
        val paused = npc("RETREAT:p1")
        val legal = (paused["battle"] as Map<*, *>)["legal"] as List<*>
        assertTrue("ACCEPT_SAP" in legal)
        assertFalse(legal.any { it.toString().endsWith("_2H") })
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true, "twoHands" to true, "mastery" to "SAP"))
        }
        assertEquals(before, saved())
        assertEquals(paused, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun untrainedTwoHandedWeaponReactionReplaysWithoutAnUnchosenMastery() {
        prepare("longsword", trained = false)
        faces.addAll(listOf(1, 18))
        invite("resident:second")
        val paused = npc("RETREAT:p1")
        val legal = (paused["battle"] as Map<*, *>)["legal"] as List<*>
        assertTrue("ACCEPT_WEAPON_2H" in legal)
        assertFalse("ACCEPT_SAP_2H" in legal)
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true, "twoHands" to true, "mastery" to "SAP"))
        }
        assertEquals(before, saved())
        val payload = mapOf("accept" to true, "weapon" to true, "twoHands" to true)
        val command = cmd(CampaignVerb.REACT, payload)
        faces.addAll(listOf(18, 1))
        val result = send(CampaignVerb.REACT, payload)
        assertEquals(result, run(command))
        assertEquals(result, run())
        val decision = requireNotNull(saved().party).decisions.last()
        assertEquals("ACCEPT_WEAPON_2H", decision.key)
        assertEquals(listOf(20, 10), decision.rolls.map { it.sides })
        assertTrue(((result["battle"] as Map<*, *>)["effects"] as List<*>).isEmpty())
        assertTrue(faces.isEmpty())
    }
}
