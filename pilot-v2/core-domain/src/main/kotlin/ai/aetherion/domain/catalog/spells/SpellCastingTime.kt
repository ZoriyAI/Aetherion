package ai.aetherion.domain

@JvmInline
value class CastingTimeAmount(val value: Int) {
    init {
        require(value > 0) { "Casting time amount must be positive." }
    }
}

@JvmInline
value class ReactionTriggerText(val raw: String) {
    init {
        require(raw.isNotBlank()) { "Reaction trigger cannot be blank." }
    }
}

enum class CastingTimeUnit { MINUTE, HOUR }

enum class SpellCastingPurpose { OVERGROWTH, ENRICHMENT }

/** Source metadata only: a trigger description does not grant a legal reaction. */
sealed interface SpellCastTiming {
    data object Action : SpellCastTiming
    data object BonusAction : SpellCastTiming
    data class Reaction(val trigger: ReactionTriggerText?) : SpellCastTiming
    data class Elapsed(val amount: CastingTimeAmount, val unit: CastingTimeUnit) : SpellCastTiming

    /** Ritual is a casting mode; its additional time is not inferred by this projection. */
    data object Ritual : SpellCastTiming

    data class Alternatives(val first: CastingTimeOption, val second: CastingTimeOption) : SpellCastTiming {
        init {
            require(first.timing !is Alternatives && second.timing !is Alternatives)
        }

        val options: List<CastingTimeOption> get() = listOf(first, second)
    }
}

data class CastingTimeOption(val timing: SpellCastTiming, val purpose: SpellCastingPurpose? = null)

/** Retains the exact catalog field, including spacing and reaction trigger wording. */
data class SpellCastingTime(val rawText: String, val timing: SpellCastTiming) {
    init {
        require(rawText.isNotBlank()) { "Casting time cannot be blank." }
    }
}
