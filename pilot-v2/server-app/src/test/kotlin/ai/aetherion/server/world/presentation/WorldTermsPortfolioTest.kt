package ai.aetherion.server

import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

/** A private campaign vocabulary shared by the visibility and real-process checks below. */
internal abstract class WorldPortfolioFixture {
    protected val spells = WorldTermKeys.allowed.filter { WorldTermKeys.family(it) == "SPELL" }.take(8)
    protected val skill = Skill.entries.first().name
    protected val weapon = WorldTermKeys.allowed.first { WorldTermKeys.family(it) == "WEAPON" }
    protected val unmentioned = Skill.entries.last().name
    protected val own = "class${ClassBasis.WIZARD.name}"
    protected val line = HeroLine("p1", MoveKind.QUESTION, null, "Расскажи про Иное имя")
    protected val names = (spells + skill + weapon).associateWith { "Иное имя" } + mapOf(
        own to "Волхв",
        "class${ClassBasis.BARD.name}" to "Иное имя",
        unmentioned to "Тихий знак",
    )
    protected val appearances = names.keys.filterNot { it.startsWith("class") }.mapIndexed { index, key ->
        key to "Образ мира отмечен буквой ${('А'.code + index).toChar()}."
    }.toMap()
    protected val terms = WorldTerms(
        "RU",
        names,
        lore = mapOf(
            ClassBasis.WIZARD to WorldLore("Волхв", "Герой хранит старые сказания.", "Сказание", 1),
            ClassBasis.BARD to WorldLore("Иное имя", "Герой собирает песни предков.", "Былина", 2),
        ),
        appearances = appearances,
    )
    protected val company = Company(
        "p1",
        "Острова сказаний",
        listOf(TrialHero("p1", "Элиан", ClassBasis.WIZARD, null)),
        terms,
    )
}

/** Exercises the actual narration projection; the optimizer receives numeric alias families, never game authority. */
internal class WorldTermsPortfolioTest : WorldPortfolioFixture() {
    @Test
    fun sevenAliasSlotsRepresentThreeMentionedFamiliesInsteadOfOnlySpells() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver { problem ->
                calls++
                assertEquals(7, problem.limit)
                assertEquals(7, problem.familyLimit)
                assertEquals(10, problem.rows.size)
                assertEquals(10, problem.rows.map { it.identity }.distinct().size)
                assertEquals(3, problem.rows.map { it.family }.distinct().size)
                listOf(0, 1, 2, 3, 4, 8, 9)
            },
        )
        val historical = requireNotNull(company.narrationGroup(line, PortfolioPlanner(null)).worldTerms)
        assertEquals((listOf(own) + spells.take(7)).toSet(), historical.names.keys)
        assertEquals(1, historical.names.keys.filterNot { it == own }.map(WorldTermKeys::family).distinct().size)
        val first = company.narrationGroup(line, planner)
        assertImproved(first)
        assertEquals(first, company.narrationGroup(line, planner))
        assertEquals(2, calls)
        assertEquals(terms, company.worldTerms)
    }

    @Test
    fun disabledFailedAndInvalidAdviceKeepTheExactHistoricalProjection() {
        val expected = company.narrationGroup(line, PortfolioPlanner(null))
        val planners = listOf(
            PortfolioPlanner(null),
            PortfolioPlanner(PortfolioSolver { error("isolated solver failure") }),
            PortfolioPlanner(PortfolioSolver { null }),
            PortfolioPlanner(PortfolioSolver { listOf(0, 0, 1, 2, 3, 4, 5) }),
        )
        planners.forEach { planner -> assertEquals(expected, company.narrationGroup(line, planner)) }
        assertEquals(terms, company.worldTerms)
    }

    @Test
    fun absentUnmentionedAndAlreadySaturatedVocabularyNeverCallsTheSolver() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                error("no selection competition")
            },
        )
        assertEquals(company.copy(worldTerms = null), company.copy(worldTerms = null).narrationGroup(line, planner))
        val quiet = company.narrationGroup(line.copy(words = "Слушаю ветер."), planner)
        assertEquals(setOf(own), quiet.worldTerms?.names?.keys)
        val oneFamily = company.copy(worldTerms = WorldTerms("RU", names.filterKeys { it == own || it in spells }))
        assertEquals(
            oneFamily.narrationGroup(line, PortfolioPlanner(null)),
            oneFamily.narrationGroup(line, planner),
        )
        val small = company.copy(worldTerms = WorldTerms("RU", names.filterKeys { it in setOf(own, skill, weapon) }))
        assertEquals(small, small.narrationGroup(line, planner))
        assertEquals(0, calls)
    }

    @Test
    fun oversizedVisibleVocabularyPreservesTheHistoricalWindowWithoutTruncatingSolverInput() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                error("over numeric row bound")
            },
        )
        val complete = company.copy(worldTerms = WorldTerms("RU", WorldTermKeys.allowed.associateWith { "Иное имя" }))
        assertTrue(WorldTermKeys.allowed.count { !it.startsWith("class") } > PortfolioProblem.MAX_ROWS)
        assertEquals(
            complete.narrationGroup(line, PortfolioPlanner(null)),
            complete.narrationGroup(line, planner),
        )
        assertEquals(0, calls)
    }

    @Test
    fun realInstalledOptimizerDiversifiesNarrationVocabulary() {
        val python = System.getenv("AETHERION_TEST_ORTOOLS_PYTHON")
        assumeTrue(!python.isNullOrBlank(), "Optional operator-supplied isolated OR-Tools environment")
        val planner = PortfolioPlanner(OrToolsProcess(requireNotNull(python)))
        val first = company.narrationGroup(line, planner)
        assertImproved(first)
        assertEquals(first, company.narrationGroup(line, planner))
    }

    private fun assertImproved(projected: Company) {
        val selected = requireNotNull(projected.worldTerms)
        assertEquals((listOf(own) + spells.take(5) + skill + weapon).toSet(), selected.names.keys)
        assertEquals(3, selected.names.keys.filterNot { it == own }.map(WorldTermKeys::family).distinct().size)
        assertFalse(unmentioned in selected.names)
        assertFalse("class${ClassBasis.BARD.name}" in selected.names)
        assertEquals(setOf(ClassBasis.WIZARD), selected.lore?.keys)
        assertEquals(terms.lore?.get(ClassBasis.WIZARD), selected.lore?.get(ClassBasis.WIZARD))
        assertEquals(terms.appearances?.filterKeys { it in selected.names }, selected.appearances)
        assertEquals(company.heroes, projected.heroes)
        assertEquals(company.copy(worldTerms = null), projected.copy(worldTerms = null))
        assertEquals(selected, readWorldTerms(trialJson.valueToTree(selected)))
        assertEquals(terms, company.worldTerms)
    }
}
