package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** Real damage downs one of three party heroes; SQLite restart and command receipts retain the mundane Help attempt. */
internal class CombatStabilizationCampaignTest : CombatStabilizationFixture() {
    @ParameterizedTest
    @ValueSource(ints = [9, 10])
    fun medicineThresholdSpendsOneActionRetainsZeroHpAndSurvivesDuplicateAndRestart(total: Int) {
        importDyingParty()
        val before = stored()
        val bonus = withParty { engine, _, _ -> before.sheet(engine.armorTable, "p1").skills().bonus(Skill.MEDICINE, CheckAbility.WIS) }
        assertEquals(1, bonus) // WIS 12 alone: this Fighter has no Medicine proficiency.
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to stabilize))
        faces.add(total - bonus)
        if (total == 10) faces.add(2) // A successful stabilization schedules one persisted 1d4-hour recovery.
        val view = run(command, imported)
        val after = stored()
        val battle = battle(view)
        assertEquals(mapOf("target" to target, "dc" to 10, "total" to total, "success" to (total == 10)), battle["stabilization"])
        assertEquals(listOf(total - bonus), battle["dice"])
        assertEquals(null, battle["hit"])
        assertEquals(null, battle["healed"])
        assertEquals(0, after.actors.getValue(target).currentHp)
        assertEquals(total == 10, after.actors.getValue(target).death.stable)
        assertTrue(Condition.UNCONSCIOUS in after.actors.getValue(target).conditions)
        assertOnlyActionSpent(before, after)
        val member = (battle["members"] as List<*>).map { it as Map<*, *> }.single { it["id"] == target }
        assertEquals(if (total == 10) true else null, member["stable"])
        assertEquals(view, run(command, imported))
        assertEquals(view, run(id = imported))
        assertEquals(after, stored())
        assertTrue(faces.isEmpty())
        verifyJournal(after)
        val again = command.copy(operation = "f".repeat(32), expected = command.expected + 1)
        assertThrows(IllegalArgumentException::class.java) { run(again, imported) }
        assertEquals(after, stored())
    }

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun stableHeroNeedsNoFurtherDeathSavesAndFinalEnemyDownStillShowsResult(finalEnemyDown: Boolean) {
        importDyingParty(finalEnemyDown)
        val before = stored()
        val bonus = withParty { engine, _, _ -> before.sheet(engine.armorTable, "p1").skills().bonus(Skill.MEDICINE, CheckAbility.WIS) }
        faces.add(10 - bonus)
        faces.add(2) // Scheduling belongs to the campaign dispatcher, after the Medicine check resolves.
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to stabilize))
        val helped = run(command, imported)
        val after = stored()
        assertEquals(RuntimeDeath(0, 0, true, false), after.actors.getValue(target).death)
        assertEquals(finalEnemyDown, battle(helped)["ended"])
        assertEquals(if (finalEnemyDown) "NPC_DOWN" else null, battle(helped)["outcome"])
        assertTrue(battle(helped).containsKey("stabilization"))
        assertEquals(helped, run(id = imported))
        verifyJournal(after)
        withParty { engine, _, _ ->
            val restored = engine.group.resume(after, requireNotNull(after.party))
            if (!finalEnemyDown) {
                val next = engine.group.act(after, restored, "END_TURN")
                assertEquals("p3", next.frame.next.raw)
                assertFalse(next.frame.deathSaveDue)
                assertFalse(next.view(after).containsKey("stabilization"))
            }
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun malformedSelfHealthyAndEnemyTargetsRejectWithoutSpendingOrDrawingDice() {
        importDyingParty()
        val before = stored()
        val view = run(id = imported)
        listOf("HELP_STABILIZE", "HELP_STABILIZE:", "HELP_STABILIZE:p1", "HELP_STABILIZE:p3", "HELP_STABILIZE:p4", "HELP_STABILIZE:$enemy")
            .forEach { key ->
                assertThrows(IllegalArgumentException::class.java) {
                    run(cmd(CampaignVerb.BATTLE, mapOf("order" to key)), imported)
                }
                assertEquals(before, stored())
                assertEquals(view, run(id = imported))
            }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun clarificationKeepsUntrainedAttemptAndItsCostExplicitWithoutChangingAnyState() {
        val name: (String) -> String? = { if (it == target) "Mira" else null }
        assertEquals(
            "Spend an action to try to stabilize Mira within 5 feet? " +
                "Wisdom (Medicine) check, DC 10. The action is spent on either result; no Hit Points are restored.",
            partyPromptEn(stabilize, name),
        )
        assertEquals(
            "Потратить действие и попытаться стабилизировать союзника Mira в пределах 5 футов? " +
                "Проверка Мудрости (Медицина), Сл 10. Действие расходуется при любом результате; хиты не восстанавливаются.",
            partyPrompt(stabilize, name),
        )
    }
}
