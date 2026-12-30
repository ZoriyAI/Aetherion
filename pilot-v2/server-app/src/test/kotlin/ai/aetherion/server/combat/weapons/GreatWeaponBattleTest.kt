package ai.aetherion.server

import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class GreatWeaponBattleTest : PartyWeaponMasteryFixture() {
    @Test
    fun ordinaryTwoHandedDamageRaisesOnlyOneAndTwoWithoutChangingAttackOrDieFaces() {
        val sheet = styled()
        for (face in listOf(1, 2, 3, 4, 10)) {
            faces.addAll(listOf(12, face))
            val before = thrown.size
            val result = actions(sheet).apply(ready(sheet), "WEAPON_2H:${firstResident.raw}")
            assertEquals(true, result.hit)
            assertEquals(face.coerceAtLeast(3) + 3, result.damage)
            assertEquals(listOf(20, 10), thrown.drop(before))
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun criticalTwoHandedHitRaisesBothDamageDiceAndAddsStrengthOnce() {
        val sheet = styled()
        faces.addAll(listOf(20, 1, 2))
        val result = actions(sheet).apply(ready(sheet), "WEAPON_2H:${firstResident.raw}")
        assertEquals(9, result.damage)
        assertEquals(listOf(20, 10, 10), thrown)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun ordinaryAndCriticalOneHandedHitsAndUnchosenStyleKeepOriginalValues() {
        for ((sheet, key, rolls) in listOf(
            Triple(styled(), "WEAPON", listOf(12, 1)),
            Triple(styled(), "WEAPON", listOf(20, 1, 2)),
            Triple(styled(style = null), "WEAPON_2H", listOf(12, 2)),
        )) {
            faces.addAll(rolls)
            val result = actions(sheet).apply(ready(sheet), "$key:${firstResident.raw}")
            assertEquals(rolls.drop(1).sum() + 3, result.damage)
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun masteryTwoHandedHitRetainsSapAlongsideItsDamageRule() {
        val sheet = styled()
        faces.addAll(listOf(12, 2))
        val result = actions(sheet).apply(ready(sheet), "SAP_2H:${firstResident.raw}")
        assertEquals(6, result.damage)
        assertEquals(WeaponMastery.SAP, result.state.timedMasteries.effects.single().mastery)
        assertEquals(0, result.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
    }

    @Test
    fun twoHandedOpportunityCriticalAndMasteryUseTheStyleWhileOneHandDoesNot() {
        for ((twoHands, mastery) in listOf(true to null, true to WeaponMastery.SAP, false to WeaponMastery.SAP)) {
            val sheet = styled()
            val movement = PartyBattleMovement(mapOf(sheet.hero to sheet, ally.hero to ally), profile, engine)
            val waiting = movement.move(ready(sheet).beginTurn(2), BattleOrder.RETREAT, sheet.hero)
            faces.addAll(listOf(20, 1, 2))
            val before = thrown.size
            val order = if (twoHands) BattleOrder.ACCEPT_WEAPON_2H else BattleOrder.ACCEPT_WEAPON
            val result = movement.answer(waiting, order, mastery)
            assertEquals(if (twoHands) 9 else 6, result.damage)
            val sides = if (twoHands) 10 else 8
            assertEquals(listOf(20, sides, sides), thrown.drop(before))
            assertEquals(0, result.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.REACTION)).left)
            if (mastery != null) assertEquals(mastery, result.state.timedMasteries.effects.single().mastery)
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun missesUnarmedAndShieldCannotAcquireTwoHandedDamage() {
        val sheet = styled()
        faces.addLast(1)
        assertEquals(0, actions(sheet).apply(ready(sheet), "WEAPON_2H:${firstResident.raw}").damage)
        faces.addLast(12)
        assertEquals(4, actions(sheet).apply(ready(sheet), "STRIKE:${firstResident.raw}").damage)
        val shielded = styled(shield = true)
        assertFalse(actions(shielded).legal(ready(shielded)).any { it.startsWith("WEAPON_2H:") })
        assertThrows(IllegalArgumentException::class.java) {
            actions(shielded).apply(ready(shielded), "WEAPON_2H:${firstResident.raw}")
        }
        assertEquals(listOf(20, 20), thrown)
        assertTrue(faces.isEmpty())
    }

    private fun styled(shield: Boolean = false, style: FightingStyle? = FightingStyle.GREAT_WEAPON_FIGHTING): CharacterSheet {
        val held = HeldWeapon("p1", "item:" + "d".repeat(32), "weapon:longsword", "STR")
        return characterInput(ClassBasis.FIGHTER).copy(strength = 16, dexterity = 10, shield = shield, fightingStyle = style).build(
            TrialHero("p1", "Independent fighter", ClassBasis.FIGHTER, "Another setting"),
            HeroArmorTable.load(catalog),
            held,
            trainedWeapons = setOf(held.id),
        )
    }

    private fun ready(sheet: CharacterSheet) = frame(sheet).withUnit(firstResident) { temporary(it, 30) }
}

internal class GreatWeaponBattleReplayTest : CampaignVersatileFixture() {
    @Test
    fun twoHandedCriticalKeepsActualFacesAndRestoresWithoutRollingAgain() {
        prepare()
        begin()
        val input = mapOf("order" to "WEAPON_2H")
        val command = cmd(CampaignVerb.BATTLE, input)
        faces.addAll(listOf(20, 1, 2))
        val result = send(CampaignVerb.BATTLE, input)
        assertEquals(9, battle(result)["damage"])
        assertEquals(listOf(20, 1, 2), battle(result)["dice"])
        assertEquals(listOf(20, 10, 10), rollSides("WEAPON_2H"))
        val saved = payload()
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertEquals(saved, payload())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun opportunityStyleKeepsTheRawTapeAcrossReopen() {
        prepare()
        begin(1, 20)
        send(CampaignVerb.NPC_STEP)
        val input = mapOf("accept" to true, "weapon" to true, "twoHands" to true)
        val command = cmd(CampaignVerb.REACT, input)
        faces.addAll(listOf(12, 1))
        val result = send(CampaignVerb.REACT, input)
        assertEquals(6, battle(result)["damage"])
        assertEquals(listOf(12, 1), battle(result)["dice"])
        assertEquals(listOf(20, 10), rollSides("ACCEPT_WEAPON_2H"))
        val saved = payload()
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertEquals(saved, payload())
        assertTrue(faces.isEmpty())
    }

    private fun prepare() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        val input = trialJson.valueToTree<com.fasterxml.jackson.databind.node.ObjectNode>(sheet.copy(strength = 16))
            .put("weapon", "weapon:longsword").put("weaponAbility", "STR").put("fightingStyle", "GREAT_WEAPON_FIGHTING")
        send(CampaignVerb.SHEET, input)
    }
}

internal class GreatWeaponSpellTest : PartyWeaponMasteryFixture() {
    @Test
    fun fireBoltRetainsItsActualDamageDiceAfterStyledWeaponResolutionOnTheSameEngine() {
        val held = HeldWeapon("p1", "item:" + "d".repeat(32), "weapon:longsword", "STR")
        val fighter = characterInput(ClassBasis.FIGHTER).copy(
            strength = 10,
            shield = false,
            armor = null,
            fightingStyle = FightingStyle.GREAT_WEAPON_FIGHTING,
        ).build(
            TrialHero("p1", "Another fighter", ClassBasis.FIGHTER, "Another setting"),
            HeroArmorTable.load(catalog),
            held,
        )
        faces.addAll(listOf(12, 1))
        assertEquals(3, actions(fighter).apply(frame(fighter), "WEAPON_2H:${firstResident.raw}").damage)
        val wizard = characterInput(ClassBasis.WIZARD).copy(armor = null, shield = false, intelligence = 16).build(
            TrialHero("p1", "Another wizard", ClassBasis.WIZARD, "Unrelated setting"),
            HeroArmorTable.load(catalog),
            spells = setOf(CampaignSpell.valueOf("FIRE_BOLT")),
        )
        val ready = frame(wizard).withUnit(firstResident) { it.relocated(point = ai.aetherion.domain.Point3(30.0, 0.0, 0.0)) }
            .withUnit(secondResident) { it.relocated(point = ai.aetherion.domain.Point3(35.0, 0.0, 0.0)) }
        faces.addAll(listOf(12, 1))
        val result = actions(wizard).apply(ready, "FIRE_BOLT:${firstResident.raw}")
        assertEquals(1, result.damage)
        assertEquals(listOf(20, 10, 20, 10), thrown)
        assertTrue(faces.isEmpty())
    }
}
