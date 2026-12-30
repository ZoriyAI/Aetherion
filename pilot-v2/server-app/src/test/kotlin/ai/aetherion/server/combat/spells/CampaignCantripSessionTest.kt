package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.Pool
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files

internal open class CampaignCantripFixture : CampaignPartyFixture() {
    protected val target = "resident:opening"

    protected fun prepare(basis: ClassBasis): ObjectNode {
        val members = draft(1).heroes.map { it.copy(basis = basis) }
        send(CampaignVerb.CREATE, Company("p1", group.premise, members))
        assertEquals(emptyList<String>(), send(CampaignVerb.ACCEPT)["selectedSpells"])
        return trialJson.valueToTree(characterInput(basis).copy(armor = null, shield = false, wisdom = 16))
    }

    protected fun select(basis: ClassBasis, spell: CampaignSpell) {
        val input = prepare(basis)
        input.putArray("spells").add(spell.id)
        val selected = send(CampaignVerb.SHEET, input)
        assertEquals(listOf(spell.id), selected["selectedSpells"])
        assertEquals(emptyList<String>(), selected["spellOptions"])
        assertEquals(listOf(spell.id), saved().spells["p1"])
        assertEquals(selected, run())
    }

    protected fun start(basis: ClassBasis, spell: CampaignSpell) {
        select(basis, spell)
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        assertNotNull(saved().party)
        assertTrue("${spell.name}:$target" in legal())
        assertFalse(battleView().containsKey("spellSave"))
        assertTrue(faces.isEmpty())
    }

    protected fun cast(order: String) = send(CampaignVerb.BATTLE, mapOf("order" to order))
    protected fun battleView(view: Map<String, Any?> = run()) = view["battle"] as Map<*, *>
    protected fun legal() = battleView()["legal"] as List<*>

    protected fun assertPayment(before: ActorRuntimeState) {
        val after = saved().actor()
        assertEquals(before.slots, after.slots)
        assertEquals(before.resources.filter { it.pool != Pool.ACTION }, after.resources.filter { it.pool != Pool.ACTION })
        assertEquals(0, after.resources.single { it.pool == Pool.ACTION }.left)
    }

    protected fun assertReplay(spell: CampaignSpell, rolls: List<Int>, sides: List<Int>, damage: Int): Map<String, Any?> {
        val key = "${spell.name}:$target"
        val before = saved().actor()
        val operation = cmd(CampaignVerb.BATTLE, mapOf("order" to key))
        faces.addAll(rolls)
        val result = cast(key)
        val committed = saved()
        assertEquals(damage, battleView(result)["damage"])
        assertEquals(rolls, battleView(result)["dice"])
        val decision = requireNotNull(committed.party).decisions.single()
        assertEquals("p1", decision.owner)
        assertEquals(key, decision.key)
        assertEquals(rolls.zip(sides).map { (face, die) -> ThrownFace(die, face) }, decision.rolls)
        assertEquals(result, run(operation))
        // Each run closes and reopens the actual campaign SQLite and reconstructs its encounter.
        assertEquals(result, run())
        assertEquals(committed, saved())
        assertPayment(before)
        assertFalse(key in legal())
        assertThrows(IllegalArgumentException::class.java) { cast(key) }
        assertEquals(committed, saved())
        assertTrue(faces.isEmpty())
        return result
    }
}

internal class CampaignCantripSessionTest : CampaignCantripFixture() {
    @Test
    fun allTwelveClassesSelectOnlyTheirReviewedSpellIdsAndReopenTheirSheet() {
        val root = directory
        ClassBasis.entries.forEach { basis ->
            directory = Files.createDirectories(root.resolve(basis.name))
            revision = 0L
            val input = prepare(basis)
            val expected = when (basis) {
                ClassBasis.BARD -> setOf("spell:healing-word")
                ClassBasis.CLERIC -> setOf("spell:healing-word", "spell:sacred-flame")
                ClassBasis.DRUID -> setOf("spell:healing-word", "spell:poison-spray")
                ClassBasis.SORCERER, ClassBasis.WIZARD -> setOf(
                    "spell:fire-bolt",
                    "spell:poison-spray",
                    "spell:magic-missile",
                    "spell:ray-of-frost",
                    "spell:shocking-grasp",
                )
                ClassBasis.WARLOCK -> setOf("spell:eldritch-blast", "spell:poison-spray", "spell:hellish-rebuke")
                else -> emptySet()
            }
            assertEquals(expected, (run()["spellOptions"] as List<*>).toSet(), basis.name)
            if (expected.isNotEmpty()) input.set<JsonNode>("spells", trialJson.valueToTree(expected.toList()))
            val selected = send(CampaignVerb.SHEET, input)
            assertEquals(expected, (selected["selectedSpells"] as List<*>).toSet(), basis.name)
            assertEquals(selected, run())
            assertEquals(expected, saved().spells["p1"].orEmpty().toSet())
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun eldritchBlastPersistsItsAdjacentAttackAndNeverRollsOrSpendsTwice() {
        start(ClassBasis.WARLOCK, CampaignSpell.valueOf("ELDRITCH_BLAST"))
        val result = assertReplay(CampaignSpell.valueOf("ELDRITCH_BLAST"), listOf(19, 18, 2), listOf(20, 20, 10), 2)
        assertEquals(true, battleView(result)["hit"])
        assertFalse(battleView(result).containsKey("spellSave"))
    }

    @Test
    fun poisonSprayPersistsItsD12AttackAndNeverRollsOrSpendsTwice() {
        start(ClassBasis.WIZARD, CampaignSpell.valueOf("POISON_SPRAY"))
        val result = assertReplay(CampaignSpell.valueOf("POISON_SPRAY"), listOf(19, 18, 2), listOf(20, 20, 12), 2)
        assertEquals(true, battleView(result)["hit"])
        assertFalse(battleView(result).containsKey("spellSave"))
    }

    @Test
    fun sacredFlamePersistsTargetDexterityFailureAgainstWisdomDcAndNeverRollsTwice() {
        start(ClassBasis.CLERIC, CampaignSpell.valueOf("SACRED_FLAME"))
        val result = assertReplay(CampaignSpell.valueOf("SACRED_FLAME"), listOf(12, 2), listOf(20, 8), 2)
        assertNull(battleView(result)["hit"])
        assertEquals(save(false), battleView(result)["spellSave"])
        val members = battleView(result)["members"] as List<*>
        assertTrue(members.any { (it as Map<*, *>)["id"] == target })
    }

    @Test
    fun successfulSacredFlameSaveTakesNoDamageAndTheNextOrderClearsItsProjection() {
        start(ClassBasis.CLERIC, CampaignSpell.valueOf("SACRED_FLAME"))
        val before = saved()
        val result = assertReplay(CampaignSpell.valueOf("SACRED_FLAME"), listOf(13), listOf(20), 0)
        assertEquals(save(true), battleView(result)["spellSave"])
        assertNull(battleView(result)["hit"])
        assertEquals(before.residents.memories, saved().residents.memories)
        val next = cast("END_TURN")
        assertFalse(battleView(next).containsKey("spellSave"))
        assertEquals(next, run())
        assertTrue(faces.isEmpty())
    }

    private fun save(success: Boolean) = mapOf(
        "target" to target,
        "ability" to "DEX",
        "dc" to 13,
        "success" to success,
        "automaticFailure" to false,
    )
}

internal class CampaignCantripGuardSessionTest : CampaignCantripFixture() {
    @Test
    fun malformedWrongClassDuplicateAndDisplayNameSelectionsCannotRecordASheet() {
        val input = prepare(ClassBasis.CLERIC)
        val before = saved()
        val view = run()
        val invalid = listOf(
            listOf("spell:eldritch-blast"), listOf("spell:poison-spray"), listOf("Sacred Flame"),
            listOf("SACRED_FLAME"), listOf("spell:sacred-flame", "spell:sacred-flame"),
            listOf("spell:unknown"), listOf(true), emptyList<String>(), "spell:sacred-flame", null,
        )
        invalid.forEach { value ->
            input.set<JsonNode>("spells", trialJson.valueToTree(value))
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, input) }
            assertEquals(before, saved())
            assertEquals(view, run())
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun cancelledEncounterAndDeclinedCantripProposalPreserveAllResourcesAndJournal() {
        select(ClassBasis.WARLOCK, CampaignSpell.valueOf("ELDRITCH_BLAST"))
        val actor = saved().actor()
        say("Вызываю Дину на поединок")
        send(CampaignVerb.CANCEL)
        assertNull(saved().party)
        assertEquals(actor, saved().actor())
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val before = saved()
        action = "ELDRITCH_BLAST:$target"
        say("Могу направить колдовской заряд в Дину?")
        say("Отказываюсь от заклинания, ничего не трачу.")
        val after = saved()
        assertEquals(before.actors, after.actors)
        assertEquals(before.party, after.party)
        assertEquals(before.residents, after.residents)
        assertTrue(action in legal())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun staleSpoofedUnselectedAndAlteredReplayCommandsAreRejectedBeforeAnyRollOrSpend() {
        start(ClassBasis.CLERIC, CampaignSpell.valueOf("SACRED_FLAME"))
        val valid = cmd(CampaignVerb.BATTLE, mapOf("order" to "SACRED_FLAME:$target"))
        val before = saved()
        assertThrows(StorageFailure.Conflict::class.java) { run(valid.copy(expected = revision - 1)) }
        assertThrows(IllegalArgumentException::class.java) { run(valid.copy(seat = "p2")) }
        for (order in listOf("SACRED_FLAME:p1", "SACRED_FLAME:resident:second", "ELDRITCH_BLAST:$target", "POISON_SPRAY:$target")) {
            assertThrows(IllegalArgumentException::class.java) { cast(order) }
        }
        assertEquals(before, saved())
        assertTrue(faces.isEmpty())
        faces.add(13)
        val result = cast("SACRED_FLAME:$target")
        val committed = saved()
        assertEquals(result, run(valid))
        val changed = valid.copy(input = trialJson.valueToTree(mapOf("order" to "END_TURN")))
        assertThrows(StorageFailure.Conflict::class.java) { run(changed) }
        assertEquals(committed, saved())
        assertEquals(result, run())
        assertTrue(faces.isEmpty())
    }
}
