package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import com.fasterxml.jackson.core.JsonProcessingException
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class FourthGrowthPersistenceTest {
    private val third = ThirdLevelGain(null, 8, HeroSubclass.CHAMPION)
    private val old = LevelGain(null, 8, third = third)
    private val fourth = FourthLevelGain(null, 8, listOf(CheckAbility.STR, CheckAbility.STR))

    @Test
    fun oldReceiptKeepsItsExactShapeAndFourthRoundTripsWithoutCoercion() {
        val legacy = """{"face":null,"gain":8,"third":{"face":null,"gain":8,"subclass":"CHAMPION"}}"""
        assertEquals(old, trialJson.readValue(legacy, LevelGain::class.java))
        assertEquals(trialJson.readTree(legacy), trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(old))
        val current = old.copy(fourth = fourth)
        assertEquals(current, trialJson.readValue(trialJson.writeValueAsString(current), LevelGain::class.java))
        val invalidReceipts = listOf(
            "null",
            """{"face":null,"gain":8,"abilities":[0,0]}""",
            """{"face":null,"gain":8,"abilities":["STR","STR"],"extra":true}""",
            """{"face":null,"gain":8.0,"abilities":["STR","STR"]}""",
        )
        for (invalid in invalidReceipts) {
            val tree = trialJson.readTree(legacy) as com.fasterxml.jackson.databind.node.ObjectNode
            tree.set<com.fasterxml.jackson.databind.JsonNode>("fourth", trialJson.readTree(invalid))
            assertThrows(JsonProcessingException::class.java) { trialJson.treeToValue(tree, LevelGain::class.java) }
        }
    }

    @Test
    fun replayCanAddFourthButCannotReplaceAnAlreadyRecordedChoiceOrOldHp() {
        val current = old.copy(fourth = fourth)
        assertTrue(old.precedes(current))
        assertFalse(current.precedes(old))
        assertFalse(current.precedes(current.copy(fourth = fourth.copy(abilities = listOf(CheckAbility.DEX, CheckAbility.DEX)))))
        assertFalse(old.precedes(current.copy(gain = 9)))
        assertFalse(old.precedes(current.copy(third = third.copy(gain = 9))))
    }
}

internal class FourthGrowthEvidenceTest : PublicRemarkFixture() {
    @Test
    fun onlyANewPublicConsequenceAfterThirdEvidenceEntersFourthWindow() {
        val game = remarkGame().copy(growth = CampaignGrowth(evidence = 1, thirdWindow = MilestoneWindow(evidence = 2)))
        val previous = game.copy(base = game.base.copy(story = game.base.story.copy(history = game.base.story.history.take(4))))
        val collected = game.collectGrowthEvidence(previous, CampaignVerb.SPEAK)
        assertEquals(listOf(4), collected.growth?.fourthWindow?.pending)
        assertEquals(game.growth?.thirdWindow, collected.growth?.thirdWindow)
        assertEquals(collected, collected.collectGrowthEvidence(previous, CampaignVerb.SPEAK))
        val reviewed = collected.copy(growth = collected.growth?.copy(fourthWindow = MilestoneWindow(evidence = 4)))
        assertEquals(reviewed, reviewed.collectGrowthEvidence(previous, CampaignVerb.SPEAK))
        val words = game.copy(remarks = listOf(PublicRemark(4, 2)))
        assertEquals(words, words.collectGrowthEvidence(previous, CampaignVerb.SPEAK))
        val invalid = words.copy(growth = words.growth?.copy(fourthWindow = MilestoneWindow(pending = listOf(4))))
        assertThrows(IllegalArgumentException::class.java) { invalid.validateRemarks() }
    }
}
