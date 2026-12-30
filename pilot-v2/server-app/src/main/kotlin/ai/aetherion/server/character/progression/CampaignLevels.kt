package ai.aetherion.server

import ai.aetherion.domain.CharacterLevel

/**
 * Executable campaign coverage, separate from the book-wide validity of [CharacterLevel].
 * Slots and resources use [next] together so a valid domain level cannot silently exceed supported campaign mechanics.
 */
internal object CampaignLevels {
    val supported = 1..5

    /** Rejects the terminal supported level before any advancement calculation or state change. */
    fun next(current: CharacterLevel): CharacterLevel {
        require(current.value in supported && current.value < supported.last)
        return CharacterLevel(current.value + 1)
    }
}
