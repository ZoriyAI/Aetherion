package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class GmReferencesTest : CombatFixture() {
    private val view = mapOf(
        "phase" to CampaignPhase.PLAY,
        "seat" to "p1",
        "sheet" to emptyMap<String, String>(),
        "equippedWeapon" to mapOf("id" to "weapon:dagger", "instanceId" to "PRIVATE_INSTANCE"),
        "selectedSpells" to listOf("spell:healing-word"),
        "preparedCureWounds" to true,
        "spellOptions" to listOf("spell:fire-bolt"),
        "weaponOptions" to listOf(mapOf("id" to "weapon:club")),
        "runtime" to mapOf("currentHp" to 17, "slots" to "PRIVATE_SLOTS"),
        "factLog" to "PRIVATE_RECEIPT",
    )

    private fun context() = trialJson.createObjectNode().put("continuity", "Existing public consequence")

    @Test
    fun naturalRussianAndEnglishQuestionSelectOnlyExplicitlyNamedOwnBasis() {
        val references = GmReferences(catalog) { true }
        for (words in listOf("Что можно делать кинжалом?", "What can a dagger do?", "Explain weapon:dagger")) {
            val tree = context()
            references.attach(tree, view, HeroLine("p1", MoveKind.QUESTION, null, words))
            val data = tree.required("gmReferences")
            assertEquals(listOf("weapon:dagger"), data.required("cards").map { it.required("id").asText() })
            assertEquals("GENERAL_RULES_ONLY", data.required("disclosure").asText())
            assertEquals("ADVISORY", data.required("cards")[0].required("usage").asText())
            assertEquals("Existing public consequence", tree.required("continuity").asText())
            assertFalse(tree.toString().contains("PRIVATE_"))
            assertFalse(tree.toString().contains("currentHp"))
        }
    }

    @Test
    fun onlyChosenOrPreparedSpellCanBeReferencedNotOptionsOrUnknownIds() {
        val references = GmReferences(catalog) { true }
        val tree = context()
        references.attach(tree, view, HeroLine("p1", MoveKind.QUESTION, null, "Healing Word and Cure Wounds"))
        assertEquals(
            listOf("spell:healing-word", "spell:cure-wounds"),
            tree.required("gmReferences").required("cards").map { it.required("id").asText() },
        )
        for (words in listOf("Fire Bolt", "Дубинка", "weapon:missing", "кинжальный", "Что у меня есть?")) {
            val untouched = context()
            references.attach(untouched, view, HeroLine("p1", MoveKind.QUESTION, null, words))
            assertEquals(context(), untouched)
        }
    }

    @Test
    fun disabledBrokenWrongSeatHiddenOrActionRequestCannotReadReferences() {
        val question = HeroLine("p1", MoveKind.QUESTION, null, "Кинжал")
        val references = GmReferences(catalog) { true }
        for (projected in listOf(view - "sheet", view + ("seat" to "p2"), view + ("phase" to CampaignPhase.HANDOFF))) {
            val tree = context()
            references.attach(tree, projected, question)
            assertEquals(context(), tree)
        }
        for (enabled in listOf<() -> Boolean>({ false }, { error("Invalid operator configuration") })) {
            val tree = context()
            GmReferences(catalog, enabled).attach(tree, view, question)
            assertEquals(context(), tree)
        }
        val tree = context()
        references.attach(tree, view, question.copy(kind = MoveKind.FREE))
        assertEquals(context(), tree)
    }

    @Test
    fun catalogDescriptionIsNotAnExecutionCapabilityAndContainsNoSelectionReason() {
        val tree = context()
        GmReferences(catalog) { true }.attach(tree, view, HeroLine("p1", MoveKind.QUESTION, null, "Кинжал"))
        val card = tree.required("gmReferences").required("cards")[0]
        assertEquals(setOf("id", "ru", "en", "usage", "source", "edition"), card.fieldNames().asSequence().toSet())
        assertEquals("srd-2024", card.required("edition").asText())
        assertTrue(card.required("ru").required("description").asText().isNotBlank())
        assertFalse(view.containsKey("gmReferences"))
    }
}
