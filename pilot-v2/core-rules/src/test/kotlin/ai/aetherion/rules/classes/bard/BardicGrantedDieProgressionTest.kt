package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DieSides
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A surviving die keeps its grant size, while forged future or non-Bard sizes remain invalid. */
internal class BardicGrantedDieProgressionTest {
    @Test
    fun sourceProgressionAdmitsEarlierD6AtFiveWithoutAdmittingAFutureOrArbitraryDie() {
        val fourth = BardicInspiration(CharacterLevel(4), 3)
        val fifth = BardicInspiration(CharacterLevel(5), 3)
        assertTrue(fourth.supportsGrantedDie(DieSides(6)))
        assertFalse(fourth.supportsGrantedDie(DieSides(8)))
        assertTrue(fifth.supportsGrantedDie(DieSides(6)))
        assertTrue(fifth.supportsGrantedDie(DieSides(8)))
        assertFalse(fifth.supportsGrantedDie(DieSides(4)))
        assertFalse(fifth.supportsGrantedDie(DieSides(10)))
        assertFalse(fifth.supportsGrantedDie(DieSides(12)))
    }
}
