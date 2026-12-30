package ai.aetherion.server

import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignMonkStrikeTest : CampaignMonkStrikeFixture() {
    @Test
    fun levelOneStrengthMartialDieSpendsOnlyActionAndKeepsBonusAvailable() {
        prepareStrikes(veteran = false)
        strikeBattle()
        val after = hit("ART_STR_DIE", listOf(12, 2), 3, listOf(20, 6))
        assertEquals(0, left(Pool.ACTION, after))
        assertEquals(1, left(Pool.BONUS_ACTION, after))
        assertTrue("BONUS_DEX_DIE" in legal(after))
        assertFalse(legal(after).any { it.toString().startsWith("FLURRY_") })
        assertFalse(battle(after).containsKey("flurryRemaining"))
    }

    @Test
    fun dexterityAndMartialDieAreIndependentFromFixedDamage() {
        prepareStrikes(veteran = false)
        strikeBattle()
        hit("ART_DEX_FIXED", listOf(12), 3, listOf(20))
        order("END_TURN")
        npc("END_TURN")
        hit("ART_DEX_DIE", listOf(12, 2), 4, listOf(20, 6))
    }

    @Test
    fun bonusStrikeNeedsNoAttackAndKeepsFocusAndAction() {
        prepareStrikes()
        strikeBattle()
        val before = saved().actor().resources.filter { it.pool != Pool.BONUS_ACTION }
        val after = hit("BONUS_DEX_DIE", listOf(12, 1), 3, listOf(20, 6))
        assertEquals(1, left(Pool.ACTION, after))
        assertEquals(0, left(Pool.BONUS_ACTION, after))
        assertEquals(2, left(Pool.FOCUS, after))
        assertEquals(before, saved().actor().resources.filter { it.pool != Pool.BONUS_ACTION })
        assertRejected(mapOf("order" to "BONUS_STR_FIXED"))
        assertRejected(mapOf("order" to "FLURRY_STR_FIXED"))
    }
}

internal class CampaignMonkStrikeFlurryTest : CampaignMonkStrikeFixture() {
    @Test
    fun flurryPaysOnceThenWaitsAcrossRetryAndReopenForExplicitFollow() {
        prepareStrikes()
        strikeBattle()
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "FLURRY_DEX_DIE"))
        val first = hit("FLURRY_DEX_DIE", listOf(12, 1), 3, listOf(20, 6))
        assertEquals(1, battle(first)["flurryRemaining"])
        assertEquals(1, left(Pool.FOCUS, first))
        assertEquals(0, left(Pool.BONUS_ACTION, first))
        assertEquals(1, left(Pool.ACTION, first))
        assertRetryAndStale(command, first)
        assertRejected(mapOf("order" to "FLURRY_STR_DIE"))
        val second = hit("FOLLOW_STR_FIXED", listOf(12), 2, listOf(20))
        assertFalse(battle(second).containsKey("flurryRemaining"))
        assertEquals(1, left(Pool.FOCUS, second))
        assertEquals(0, left(Pool.BONUS_ACTION, second))
        assertRejected(mapOf("order" to "FOLLOW_DEX_FIXED"))
    }

    @Test
    fun voluntaryMovementForfeitsUnusedFollowWithoutRefundOrExtraRoll() {
        prepareStrikes()
        strikeBattle()
        order("DISENGAGE")
        miss("FLURRY_DEX_FIXED")
        val moved = order("RETREAT")
        assertFalse(battle(moved).containsKey("flurryRemaining"))
        order("APPROACH")
        assertRejected(mapOf("order" to "FOLLOW_STR_FIXED"))
        assertEquals(1, left(Pool.FOCUS))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun ordinaryActionForfeitsUnusedFollowWithoutChargingAgain() {
        prepareStrikes()
        strikeBattle()
        miss("FLURRY_DEX_FIXED")
        val acted = order("DODGE")
        assertFalse(battle(acted).containsKey("flurryRemaining"))
        assertRejected(mapOf("order" to "FOLLOW_STR_FIXED"))
        assertEquals(1, left(Pool.FOCUS))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun deathOfTheLastOpponentEndsTheFlurryWithoutAnAutomaticSecondAttack() {
        prepareStrikes()
        strikeBattle()
        val after = hit("FLURRY_DEX_DIE", listOf(12, 6), 8, listOf(20, 6))
        assertEquals(true, battle(after)["ended"])
        assertFalse(battle(after).containsKey("flurryRemaining"))
        assertEquals(1, left(Pool.FOCUS, after))
        assertEquals(0, left(Pool.BONUS_ACTION, after))
        assertRejected(mapOf("order" to "FOLLOW_DEX_DIE"))
    }

    @Test
    fun unusedFollowExpiresAtEndOfTurnWithoutRollingOrChargingAgain() {
        prepareStrikes()
        strikeBattle()
        miss("FLURRY_DEX_FIXED")
        val ended = order("END_TURN")
        assertFalse(battle(ended).containsKey("flurryRemaining"))
        npc("END_TURN")
        assertFalse(battle().containsKey("flurryRemaining"))
        assertRejected(mapOf("order" to "FOLLOW_STR_DIE"))
        assertEquals(1, left(Pool.FOCUS))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun focusMovementAndFlurryCompeteForTheSameBonusAction() {
        prepareStrikes()
        strikeBattle()
        order("PATIENT_DEFENSE_FOCUS")
        assertRejected(mapOf("order" to "FLURRY_DEX_DIE"))
        assertEquals(1, left(Pool.FOCUS))
        order("END_TURN")
        npc("END_TURN")
        miss("FLURRY_STR_DIE")
        assertRejected(mapOf("order" to "STEP_OF_WIND_FOCUS"))
        assertEquals(0, left(Pool.FOCUS))
        miss("FOLLOW_DEX_FIXED")
        order("END_TURN")
        npc("END_TURN")
        assertRejected(mapOf("order" to "FLURRY_STR_FIXED"))
        assertTrue("BONUS_STR_FIXED" in legal())
    }
}

internal class CampaignMonkStrikeWeaponTest : CampaignMonkStrikeFixture() {
    @Test
    fun quarterstaffDexterityUsesCatalogDieAndKeepsTheEquippedIdentity() {
        prepareStrikes(weapon = "weapon:quarterstaff")
        val equipped = run()["equippedWeapon"]
        strikeBattle()
        val after = hit("ART_WEAPON_DEX", listOf(12, 1), 3, listOf(20, 6))
        assertEquals(equipped, after["equippedWeapon"])
    }

    @Test
    fun twoHandedStrengthMartialDieReplacesCatalogD8() {
        prepareStrikes(weapon = "weapon:quarterstaff")
        strikeBattle()
        hit("ART_WEAPON_STR_DIE_2H", listOf(12, 1), 2, listOf(20, 6))
    }

    @Test
    fun twoHandedDexterityMayIndependentlyRetainTheCatalogDie() {
        prepareStrikes(weapon = "weapon:quarterstaff")
        strikeBattle()
        hit("ART_WEAPON_DEX_2H", listOf(12, 1), 3, listOf(20, 8))
    }

    @Test
    fun twoHandedDexterityMaySelectMartialDieWithoutChangingWeapon() {
        prepareStrikes(weapon = "weapon:quarterstaff")
        strikeBattle()
        hit("ART_WEAPON_DEX_DIE_2H", listOf(12, 1), 3, listOf(20, 6))
    }
}

internal class CampaignMonkStrikeReactionTest : CampaignMonkStrikeFixture() {
    @Test
    fun opportunityUsesOnlyReactionAndRejectsCrossedReactionFieldsAtomically() {
        prepareStrikes()
        strikeBattle(npcFirst = true)
        val paused = npc("RETREAT")
        assertTrue("ACCEPT_ART_DEX_DIE" in legal(paused))
        val input = mapOf("accept" to true, "martial" to "ACCEPT_ART_DEX_DIE")
        listOf(
            input + ("accept" to false),
            input + ("weapon" to true),
            input + ("twoHands" to true),
            input + ("mastery" to "TOPPLE"),
            input + ("sneak" to true),
            input + ("damage" to 99),
            input + ("martial" to "ART_DEX_DIE"),
            input + ("martial" to true),
        ).forEach { rejectReaction(it) }
        val command = cmd(CampaignVerb.REACT, input)
        faces.addAll(listOf(12, 1))
        val after = send(CampaignVerb.REACT, input)
        assertEquals(3, battle(after)["damage"])
        assertEquals(listOf(20, 6), sides())
        assertEquals(0, left(Pool.REACTION, after))
        assertEquals(1, left(Pool.ACTION, after))
        assertEquals(1, left(Pool.BONUS_ACTION, after))
        assertEquals(2, left(Pool.FOCUS, after))
        assertEquals(after, run(command))
        assertEquals(after, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun armorBlocksMartialArtsButNotStrengthFixedFlurry() {
        prepareStrikes(armor = HeroArmor.CHAIN_MAIL)
        faces.add(20)
        strikeBattle()
        assertFalse(legal().any { it.toString().startsWith("ART_") || it.toString().startsWith("BONUS_") })
        assertRejected(mapOf("order" to "FLURRY_DEX_DIE"))
        hit("FLURRY_STR_FIXED", listOf(12, 12), 2, listOf(20, 20))
        assertTrue("FOLLOW_STR_FIXED" in legal())
        assertFalse("FOLLOW_DEX_FIXED" in legal())
        assertFalse("FOLLOW_STR_DIE" in legal())
    }

    @Test
    fun wrongClassCannotClaimMonkOrdersOrSpendFocus() {
        prepareStrikes(basis = ClassBasis.FIGHTER)
        strikeBattle()
        listOf("ART_DEX_DIE", "BONUS_STR_FIXED", "FLURRY_STR_FIXED", "FOLLOW_DEX_DIE").forEach {
            assertRejected(mapOf("order" to it))
        }
        assertTrue(faces.isEmpty())
    }
}
