package ai.aetherion.domain

/** Normalizes reviewed catalog syntax without guessing missing durations or triggers. */
object SpellCastingTimeParser {
    private val elapsed = Regex("""([1-9][0-9]*) ?(minute|minutes|hour|hours)""")
    private val reaction = Regex("""1 Reaction, (when .+\S)""")

    fun parse(raw: String): SpellCastingTime {
        val timing = when (val text = raw.trim()) {
            "action", "1 Action" -> SpellCastTiming.Action
            "bonus-action" -> SpellCastTiming.BonusAction
            "reaction" -> SpellCastTiming.Reaction(null)
            "1 Action or Ritual" -> SpellCastTiming.Alternatives(
                CastingTimeOption(SpellCastTiming.Action),
                CastingTimeOption(SpellCastTiming.Ritual),
            )
            "Action (Overgrowth) or 8 hours (Enrichment)" -> plantGrowthOptions()
            else -> parseDurationOrReaction(text)
        }
        return SpellCastingTime(raw, timing)
    }

    private fun parseDurationOrReaction(text: String): SpellCastTiming {
        reaction.matchEntire(text)?.let {
            return SpellCastTiming.Reaction(ReactionTriggerText(it.groupValues[1]))
        }
        elapsed.matchEntire(text)?.let {
            val amount = CastingTimeAmount(it.groupValues[1].toInt())
            val unit = when (it.groupValues[2]) {
                "minute", "minutes" -> CastingTimeUnit.MINUTE
                "hour", "hours" -> CastingTimeUnit.HOUR
                else -> error("Unexpected casting time unit")
            }
            return SpellCastTiming.Elapsed(amount, unit)
        }
        throw IllegalArgumentException("Unsupported spell casting time descriptor: $text")
    }

    private fun plantGrowthOptions(): SpellCastTiming = SpellCastTiming.Alternatives(
        CastingTimeOption(SpellCastTiming.Action, SpellCastingPurpose.OVERGROWTH),
        CastingTimeOption(
            SpellCastTiming.Elapsed(CastingTimeAmount(8), CastingTimeUnit.HOUR),
            SpellCastingPurpose.ENRICHMENT,
        ),
    )
}
