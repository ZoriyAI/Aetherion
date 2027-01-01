package ai.aetherion.server

import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

/** Shared synthetic world construction; no production rule data is duplicated by these tests. */
internal abstract class ArchitectVocabularyFixture {
    protected val wizard = TrialHero("p1", "Элиан", ClassBasis.WIZARD, null)
    protected val group = Company("p1", "Острова сказаний", listOf(wizard))
    protected val skills = Skill.entries.map { it.name }
    protected val spells = (CampaignSpell.entries + CampaignSpell.touchHealing).associateBy { it.id }

    protected fun withTerms(company: Company, keys: Collection<String>): Company {
        val names = (company.heroes.map { "class${it.basis.name}" } + keys).associateWith { "Имя мира" }
        val lore = company.heroes.associate {
            it.basis to WorldLore("Имя мира", "Герой хранит старые сказания.", "Сказание", 1)
        }
        val appearances = names.keys.filterNot { it.startsWith("class") }.mapIndexed { index, key ->
            key to "Образ отмечен знаком ${"А".repeat(index + 1)}."
        }.toMap()
        return company.copy(worldTerms = WorldTerms("RU", names, lore = lore, appearances = appearances))
    }
}

/** Verifies useful class and ability coverage through the real Architect vocabulary projection. */
internal class ArchitectVocabularyTest : ArchitectVocabularyFixture() {
    @Test
    fun actualArchitectProjectionImprovesLateSkillAbilityCoverageWithoutChangingTheWorld() {
        var calls = 0
        val planner = PortfolioPlanner {
            calls++
            assertEquals(4, it.limit)
            assertEquals(4, it.familyLimit)
            assertEquals(7, it.rows.size)
            assertEquals(1, it.rows.map { row -> row.family }.distinct().size)
            assertEquals(2, it.rows.map { row -> row.topic }.distinct().size)
            listOf(0, 1, 2, 5)
        }
        val original = withTerms(group, skills)
        val projected = original.architectGroup(planner)
        assertEquals(setOf("classWIZARD", "ARCANA", "HISTORY", "INVESTIGATION", "INSIGHT"), projected.worldTerms?.names?.keys)
        assertEquals(projected, original.architectGroup(planner))
        assertEquals(2, calls)
        assertEquals(original.copy(worldTerms = null), projected.copy(worldTerms = null))
        assertEquals(skills.size + 1, original.worldTerms?.names?.size)
        assertEquals(projected.worldTerms, readWorldTerms(trialJson.valueToTree(projected.worldTerms)))
    }

    @Test
    fun lateSpellCanRepresentTheSecondChosenClassWithoutAddingUnrelatedMagic() {
        val first = requireNotNull(ClassBasis.WIZARD.spellList)
        val second = requireNotNull(ClassBasis.WARLOCK.spellList)
        val wizardOnly = spells.values.filter { first in it.classes && second !in it.classes }.take(4).map { it.id }
        val warlockOnly = spells.values.first { second in it.classes && first !in it.classes }.id
        assertEquals(4, wizardOnly.size)
        val company = withTerms(
            group.copy(heroes = listOf(wizard, wizard.copy(seat = "p2", basis = ClassBasis.WARLOCK))),
            wizardOnly + warlockOnly,
        )
        var calls = 0
        val planner = PortfolioPlanner {
            calls++
            assertEquals(5, it.rows.size)
            assertEquals(2, it.rows.map { row -> row.family }.distinct().size)
            listOf(0, 1, 2, 4)
        }
        assertFalse(warlockOnly in requireNotNull(company.architectGroup(PortfolioPlanner { null }).worldTerms).names)
        val projected = company.architectGroup(planner)
        val expected = setOf("classWIZARD", "classWARLOCK", warlockOnly) + wizardOnly.take(3)
        assertEquals(expected, projected.worldTerms?.names?.keys)
        assertEquals(1, calls)
        assertEquals(company.heroes, projected.heroes)
    }

    @Test
    fun twoWorldPresentationsProduceTheSameNumericProblemAndIndependentLocalLabels() {
        val first = withTerms(group, skills)
        val second = first.copy(
            worldTerms = requireNotNull(first.worldTerms).copy(
                names = requireNotNull(first.worldTerms).names.mapValues { "Другое имя" },
                lore = null,
            ),
        )
        val seen = mutableListOf<PortfolioProblem>()
        val planner = PortfolioPlanner {
            seen.add(it)
            listOf(0, 1, 2, 5)
        }
        val a = first.architectGroup(planner)
        val b = second.architectGroup(planner)
        assertEquals(seen.first(), seen.last())
        assertEquals(a.worldTerms?.names?.keys, b.worldTerms?.names?.keys)
        assertTrue(requireNotNull(a.worldTerms).names.values.all { it == "Имя мира" })
        assertTrue(requireNotNull(b.worldTerms).names.values.all { it == "Другое имя" })
    }

    @Test
    fun realInstalledOptimizerImprovesTheProductionArchitectProjection() {
        val python = System.getenv("AETHERION_TEST_ORTOOLS_PYTHON")
        assumeTrue(!python.isNullOrBlank(), "Optional operator-supplied isolated OR-Tools environment")
        val original = withTerms(group, skills)
        val planner = PortfolioPlanner(OrToolsProcess(requireNotNull(python)))
        val projected = original.architectGroup(planner)
        assertEquals(setOf("classWIZARD", "ARCANA", "HISTORY", "INVESTIGATION", "INSIGHT"), projected.worldTerms?.names?.keys)
        assertEquals(projected, original.architectGroup(planner))
    }
}

/** Verifies deterministic degradation, applicability boundaries and preservation of the chosen roster. */
internal class ArchitectVocabularyBoundaryTest : ArchitectVocabularyFixture() {
    @Test
    fun disabledKeepsLegacyButUnavailableInvalidAndFailedPlansKeepRelevantFirstBaseline() {
        val original = withTerms(group, spells.keys + skills)
        val legacy = original.architectGroup(PortfolioPlanner(null))
        assertEquals(
            (listOf("classWIZARD") + spells.keys.take(4) + skills.take(4)).toSet(),
            legacy.worldTerms?.names?.keys,
        )
        val expected = setOf("classWIZARD") + spells.values.filter { ClassBasis.WIZARD.spellList in it.classes }.take(4).map { it.id } +
            Skill.entries.filter { it in CharacterSheetClassRules.forClass(ClassBasis.WIZARD).skills }.take(4).map { it.name }
        for (solver in listOf<PortfolioSolver>(
            PortfolioSolver { null },
            PortfolioSolver { error("isolated adapter failure") },
            PortfolioSolver { listOf(0, 0, 1, 2) },
            PortfolioSolver { listOf(0, 1, 2, 999) },
        )) {
            val planner = PortfolioPlanner(solver)
            val selected = original.architectGroup(planner)
            assertEquals(expected, selected.worldTerms?.names?.keys)
            assertEquals(selected, original.architectGroup(planner))
        }
        assertEquals(spells.size + skills.size + 1, original.worldTerms?.names?.size)
    }

    @Test
    fun fourClassesStayPinnedAndKnownRelationsExcludeUnrelatedAliases() {
        val bases = listOf(ClassBasis.BARBARIAN, ClassBasis.ROGUE, ClassBasis.MONK, ClassBasis.FIGHTER)
        val heroes = bases.mapIndexed { index, basis -> wizard.copy(seat = "p${index + 1}", basis = basis) }
        val original = withTerms(group.copy(heroes = heroes), WorldTermKeys.allowed)
        val projected = original.architectGroup(PortfolioPlanner { null })
        val keys = requireNotNull(projected.worldTerms).names.keys
        assertTrue(keys.containsAll(bases.map { "class${it.name}" }))
        assertFalse(keys.any { it.startsWith("spell:") })
        assertEquals(4, keys.count { it.startsWith("class") })
        assertTrue(keys.size <= 12)
        assertEquals(heroes, projected.heroes)
        assertEquals(bases.toSet(), projected.worldTerms?.lore?.keys)
        assertEquals(original.worldTerms?.appearances?.filterKeys { it in keys }, projected.worldTerms?.appearances)
        assertEquals(WorldTermKeys.allowed.size, original.worldTerms?.names?.size)
    }

    @Test
    fun allRepresentedClassRowsUseExistingSkillsAndSpellsAndKeepSharedAliasesUnique() {
        val bases = listOf(ClassBasis.WIZARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.WARLOCK)
        val heroes = bases.mapIndexed { index, basis -> wizard.copy(seat = "p${index + 1}", basis = basis) }
        val original = withTerms(group.copy(heroes = heroes), WorldTermKeys.allowed)
        val seen = mutableListOf<PortfolioProblem>()
        val projected = original.architectGroup(
            PortfolioPlanner { problem ->
                seen.add(problem)
                null
            },
        )
        val keys = requireNotNull(projected.worldTerms).names.keys
        assertTrue(seen.isNotEmpty())
        assertTrue(seen.all { it.rows.size <= PortfolioProblem.MAX_ROWS && it.limit == 4 })
        assertTrue(seen.any { it.rows.distinctBy { row -> row.identity }.size < it.rows.size })
        assertTrue(keys.filter { it.startsWith("spell:") }.all { key -> bases.any { it.spellList in spells.getValue(key).classes } })
        assertTrue(
            keys.filter { it in skills }.all { key ->
                bases.any { Skill.valueOf(key) in CharacterSheetClassRules.forClass(it).skills }
            },
        )
        assertEquals(bases.toSet(), projected.worldTerms?.lore?.keys)
    }

    @Test
    fun absentUnrelatedAndAlreadySaturatedDictionariesNeedNoSolverCall() {
        var calls = 0
        val planner = PortfolioPlanner {
            calls++
            error("unexpected process")
        }
        assertEquals(group, group.architectGroup(planner))
        val unrelated = withTerms(group, listOf("ATHLETICS", "ACROBATICS"))
        assertEquals(setOf("classWIZARD"), unrelated.architectGroup(planner).worldTerms?.names?.keys)
        val saturated = withTerms(group, listOf("ARCANA", "INSIGHT"))
        assertEquals(saturated, saturated.architectGroup(planner))
        assertEquals(0, calls)
    }
}
