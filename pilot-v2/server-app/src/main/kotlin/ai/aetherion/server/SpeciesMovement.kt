package ai.aetherion.server

/** New typed choices constrain admission; legacy heroes retain the existing explicit 30/35 choice. */
internal fun CampaignSessionV2.requireSpeciesSpeed(seat: String, speed: Int) {
    val hero = base.story.group.heroes.single { it.seat == seat }
    hero.speciesSpeed()?.let { require(speed == it.value) }
}

internal fun CampaignCommand.walkingSpeed(game: CampaignSessionV2): Int = walkingSpeed().also {
    game.requireSpeciesSpeed(seat, it)
}

/** Recorded initiative already includes class speed. Do not add the bonus again on restoration. */
internal fun CampaignSessionV2.requireSpeciesRecordedSpeed(sheet: CharacterSheet, speed: Int) {
    val hero = base.story.group.heroes.single { it.seat == sheet.hero.raw }
    hero.speciesSpeed()?.let { require(speed == sheet.openingSpeed(it.value)) }
}

internal fun CampaignSessionV2.resumeSpeciesEncounter(engine: CampaignBattle, journal: BattleJournal): BattleOutcome {
    val replay = replayContext()
    val sheet = replay.sheet(engine.armorTable, journal.initial.hero)
    replay.requireSpeciesRecordedSpeed(sheet, journal.speed)
    return engine.resume(sheet, journal)
}
