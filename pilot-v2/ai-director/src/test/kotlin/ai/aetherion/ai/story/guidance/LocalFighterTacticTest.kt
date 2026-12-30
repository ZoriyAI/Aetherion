package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalFighterTacticTest {
    @Test
    fun fighterFeatureIsExplainedAlongsideNegotiationOnlyWhenAvailable() {
        val context = """{"battle":{"next":"p1","legal":["SECOND_WIND","END_TURN"]},"current":{"words":"Второе дыхание"},
                "influenceTargets":{"PARLEY:resident:opening":{"person":"Дина","need":"Сберечь мост"}}}"""
        val request = ObjectMapper().readTree(context)
        assertEquals(listOf("SECOND_WIND", "END_TURN", "PARLEY:resident:opening", "UNKNOWN"), LocalInfluenceStory.choices(request))
        val task = requireNotNull(LocalInfluenceStory.instruction(StoryRole.TACTIC, request))
        assertTrue(task.contains("Второе дыхание"))
        assertTrue(task.contains("SECOND_WIND"))
        assertTrue(task.contains("PARLEY"))
        val spent = ObjectMapper().readTree(context.replace("SECOND_WIND", "DODGE"))
        assertFalse(requireNotNull(LocalInfluenceStory.instruction(StoryRole.TACTIC, spent)).contains("SECOND_WIND"))
    }

    @Test
    fun surgeIsOfferedOnlyWhenIncludedInTheActiveHeroesLegalOrders() {
        val context = """{"battle":{"next":"p1","legal":["ACTION_SURGE","END_TURN"]},"current":{"words":"Всплеск действий"},
                "influenceTargets":{"PARLEY:resident:opening":{"person":"Дина","need":"Сберечь мост"}}}"""
        val request = ObjectMapper().readTree(context)
        assertEquals(listOf("ACTION_SURGE", "END_TURN", "PARLEY:resident:opening", "UNKNOWN"), LocalInfluenceStory.choices(request))
        val task = requireNotNull(LocalInfluenceStory.instruction(StoryRole.TACTIC, request))
        assertTrue(task.contains("Всплеск действий") && task.contains("ACTION_SURGE") && task.contains("UNKNOWN"))
        assertFalse(task.contains("SECOND_WIND"))
        val after = ObjectMapper().readTree(context.replace("ACTION_SURGE", "DODGE"))
        assertFalse(requireNotNull(LocalInfluenceStory.instruction(StoryRole.TACTIC, after)).contains("ACTION_SURGE"))
    }
}
