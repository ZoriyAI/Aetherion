package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class PublicRemarkValidationTest : PublicRemarkFixture() {
    @Test
    fun publicSourcesAndSeparateAuthorsRemainValidAfterHandoff() {
        val game = remarkGame().copy(remarks = listOf(PublicRemark(1, 0), PublicRemark(3, 2)))
        validate(game)
        validate(game.copy(base = game.base.copy(active = "p2", phase = CampaignPhase.HANDOFF)))
        assertEquals(listOf("p1", "p2"), game.remarks.orEmpty().map { game.base.story.history[it.position].hero.seat })
        assertEquals(MoveKind.FOLLOW, game.base.story.history[0].hero.kind)
        assertEquals(game.base.story.progress(), game.copy(remarks = null).base.story.progress())
    }

    @Test
    fun emptyDuplicateUnorderedDanglingSelfAndRemarkSourcesAreRejected() {
        val game = remarkGame()
        val invalid = listOf(
            emptyList(),
            listOf(PublicRemark(1, 0), PublicRemark(1, 0)),
            listOf(PublicRemark(3, 0), PublicRemark(3, 2)),
            listOf(PublicRemark(3, 2), PublicRemark(1, 0)),
            listOf(PublicRemark(5, 0)),
            listOf(PublicRemark(-1, 0)),
            listOf(PublicRemark(1, -1)),
            listOf(PublicRemark(Int.MAX_VALUE, 0)),
            listOf(PublicRemark(1, 1)),
            listOf(PublicRemark(1, 2)),
            listOf(PublicRemark(1, 0), PublicRemark(3, 1)),
            listOf(PublicRemark(1, 3), PublicRemark(3, 1)),
            listOf(PublicRemark(0, 0)),
        )
        for (remarks in invalid) {
            assertThrows(IllegalArgumentException::class.java) { validate(game.copy(remarks = remarks)) }
        }
        assertNull(game.remarks)
    }

    @Test
    fun onlyFreeRemarksAndPublicReferencesAreAccepted() {
        val game = remarkGame()
        val threaded = game.base.story.history[0]
        val wrong = game.copy(base = game.base.copy(story = game.base.story.copy(history = listOf(threaded, threaded))))
        assertThrows(IllegalArgumentException::class.java) { validate(wrong.copy(remarks = listOf(PublicRemark(1, 0)))) }
        val hiddenRemark = privateAt(game, 1)
        val hiddenSource = privateAt(game, 2)
        validate(hiddenRemark)
        validate(hiddenSource)
        assertThrows(IllegalArgumentException::class.java) { validate(hiddenRemark.copy(remarks = listOf(PublicRemark(1, 0)))) }
        assertThrows(IllegalArgumentException::class.java) { validate(hiddenSource.copy(remarks = listOf(PublicRemark(3, 2)))) }
        validate(game.copy(remarks = listOf(PublicRemark(1, 0), PublicRemark(3, 0))))
    }

    @Test
    fun wordsDoNotBecomeGrowthEvidenceButALaterPublicChangeStillCan() {
        val initial = remarkGame()
        val previous = initial.copy(base = initial.base.copy(story = initial.base.story.copy(history = initial.base.story.history.take(1))))
        val words = initial.copy(
            base = initial.base.copy(story = initial.base.story.copy(history = initial.base.story.history.take(2))),
            remarks = listOf(PublicRemark(1, 0)),
        )
        assertEquals(words, words.collectGrowthEvidence(previous, CampaignVerb.SPEAK))
        val changed = initial.copy(remarks = words.remarks)
        assertEquals(listOf(4), changed.collectGrowthEvidence(words, CampaignVerb.SPEAK).growth?.pending)
    }

    @Test
    fun savedGrowthCannotUseARemarkAsAnAchievement() {
        val game = remarkGame().copy(remarks = listOf(PublicRemark(1, 0)))
        assertThrows(IllegalArgumentException::class.java) { validate(game.copy(growth = CampaignGrowth(pending = listOf(1)))) }
        assertThrows(IllegalArgumentException::class.java) { validate(game.copy(growth = CampaignGrowth(evidence = 1))) }
    }
}
