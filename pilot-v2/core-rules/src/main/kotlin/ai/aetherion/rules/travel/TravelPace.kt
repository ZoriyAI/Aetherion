package ai.aetherion.rules

import ai.aetherion.domain.Feet

/**
 * Owns the minute-column walking rates and check effects from Basic Rules 2024 Travel Pace.
 * [CombatRolls] combines the returned [Modifier] values with independent circumstances.
 * Callers apply them only to checks made during travel, never after arrival.
 * Mounted travel, terrain eligibility, combat movement and daily limits belong to separate rules.
 *
 * @property feetPerMinute Distance covered in one minute of ordinary walking outside combat.
 * @see <a href="https://www.dndbeyond.com/sources/dnd/br-2024/playing-the-game#TravelPace">Travel Pace</a>
 */
enum class TravelPace(val feetPerMinute: Int) {
    SLOW(200),
    NORMAL(300),
    FAST(400),
    ;

    /**
     * Returns exact elapsed seconds; [Feet] already excludes negative distances and zero takes no time.
     * Long intermediates preserve the full distance range without overflowing during multiplication.
     * A fractional second is rejected rather than silently rounded; the current 300-foot route grid
     * is exactly representable for every pace. This function does not advance any campaign clock.
     *
     * @throws IllegalArgumentException if the distance cannot be represented as whole elapsed seconds.
     */
    fun durationSeconds(distance: Feet): Int {
        val scaled = distance.value.toLong() * SECONDS_PER_MINUTE
        require(scaled % feetPerMinute == 0L) { "Travel duration requires whole seconds" }
        val seconds = scaled / feetPerMinute
        require(seconds <= Int.MAX_VALUE) { "Travel duration exceeds supported seconds" }
        return seconds.toInt()
    }

    /**
     * Selects only the book's exact ability/skill pairs, preserving adjudicated alternative abilities.
     * Returned effects are transient inputs to the shared check resolver; this rule never rolls dice.
     */
    fun modifiers(skill: Skill, ability: CheckAbility): List<Modifier> {
        val wisdom = isWisdomTravelCheck(skill, ability)
        val stealth = ability == CheckAbility.DEX && skill == Skill.STEALTH
        return when {
            this == SLOW && wisdom -> listOf(Modifier.Advantage)
            this == FAST && wisdom -> listOf(Modifier.Disadvantage)
            this != SLOW && stealth -> listOf(Modifier.Disadvantage)
            else -> emptyList()
        }
    }

    /** Matches the book's Wisdom checks without broadening the effect to alternative governing abilities. */
    private fun isWisdomTravelCheck(skill: Skill, ability: CheckAbility): Boolean =
        ability == CheckAbility.WIS && (skill == Skill.PERCEPTION || skill == Skill.SURVIVAL)

    private companion object {
        const val SECONDS_PER_MINUTE = 60L
    }
}
