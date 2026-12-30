package ai.aetherion.server

import ai.aetherion.domain.CharacterLevel

/** Only the active hero sees legal score pairs. A committed choice is always reconstructed from the original scores. */
internal fun CampaignSessionV2.fourthView(sheet: CharacterSheet, gain: LevelGain?, free: Boolean): Map<String, Any> {
    if (gain?.third == null) return emptyMap()
    val award = gain.fourth
    val window = growth?.fourthWindow
    val mode = laterMode(award, window, free)
    val evidence = window?.evidence?.takeIf { mode == GrowthMode.CHOOSE || mode == GrowthMode.EARNED }
    val options = ScoreImprovement.choices.filter {
        it.allowed(sheet.initialScores) && (award == null || award.abilities == it.abilities)
    }
    val projection = mapOf(
        "mode" to mode.name,
        "evidence" to evidence?.let { base.story.history[it].gm.development },
        "options" to options.map { it.preview(sheet) },
        "face" to award?.face,
        "gain" to award?.gain,
    )
    return mapOf("fourth" to projection)
}

/** The fourth-level preview uses the same historical score snapshot and earned level as saved receipt validation. */
private fun ScoreImprovement.preview(sheet: CharacterSheet): Map<String, Any> {
    val before = sheet.initialScores
    val after = apply(before)
    return mapOf(
        "abilities" to abilities.map { it.name },
        "scoresBefore" to abilities.map { it.score(before).value },
        "scoresAfter" to abilities.map { it.score(after).value },
        "fixedGain" to LevelHitPoints.withImprovement(sheet, null, before, this, CharacterLevel(4)),
        "rollGains" to (1..sheet.hitDie.value).map { LevelHitPoints.withImprovement(sheet, it, before, this, CharacterLevel(4)) },
        "armorClass" to sheet.defenseAt(after).armorClass.value,
    )
}
