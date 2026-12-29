package ai.aetherion.server

/**
 * One ordered path for opening and reviewing later shared milestones.
 * The table can advance its evidence while a particular seat still has earlier choices to make.
 * Persistent window names remain stable for old campaign hashes.
 */
internal enum class LaterMilestone {
    THIRD,
    FOURTH,
    FIFTH,
    ;

    fun window(ledger: CampaignGrowth) = when (this) {
        THIRD -> ledger.thirdWindow
        FOURTH -> ledger.fourthWindow
        FIFTH -> ledger.fifthWindow
    }

    fun replace(ledger: CampaignGrowth, window: MilestoneWindow?) = when (this) {
        THIRD -> ledger.copy(thirdWindow = window)
        FOURTH -> ledger.copy(fourthWindow = window)
        FIFTH -> ledger.copy(fifthWindow = window)
    }

    companion object {
        /** Find the first window still awaiting independent public evidence. */
        fun forTable(ledger: CampaignGrowth) = entries.firstOrNull { it.window(ledger)?.evidence == null }

        /** Only a player's own earned receipts decide which review or award they can request. */
        fun forSeat(old: LevelGain): LaterMilestone = when {
            old.third == null -> THIRD
            old.fourth == null -> FOURTH
            old.fifth == null -> FIFTH
            else -> throw IllegalArgumentException("No later award available")
        }
    }
}

/** The GM sees only the latest accepted public consequence, irrespective of individual choices. */
internal fun CampaignGrowth.latestEvidence(): Int =
    fifthWindow?.evidence ?: fourthWindow?.evidence ?: thirdWindow?.evidence ?: requireNotNull(evidence)
