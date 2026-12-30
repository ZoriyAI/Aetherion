package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.MonkFocus
import ai.aetherion.rules.Pool

/** Read the class entitlement from [MonkFocus] independently of any movement or strike options. */
internal val CharacterSheet.focusLimit: Int?
    get() = if (basis == ClassBasis.MONK) MonkFocus(level).maximum.takeIf { it > 0 } else null

/** Old journals have no unspent counter. Display the entitlement without rewriting the actor at read time. */
internal fun ActorRuntimeState.withFocusCounter(sheet: CharacterSheet): ActorRuntimeState {
    val limit = sheet.focusLimit ?: return this
    if (resources.any { it.pool == Pool.FOCUS }) return this
    return copy(resources = resources + RuntimePool(Pool.FOCUS, limit, limit))
}

/**
 * SRD 5.2.1 pp29,51: one class speed contribution, resolved only at initiative before armor penalties.
 * Monk Unarmored Movement excludes any armor or shield. Barbarian Fast Movement starts at five and
 * excludes Heavy armor alone. Duel and party adapters store this result; replay never adds it again.
 */
internal fun CharacterSheet.openingSpeed(base: Int): Int {
    val entitled = when (basis) {
        ClassBasis.MONK -> level.value >= 2 && armor == null && !shield
        ClassBasis.BARBARIAN -> level.value >= 5 && !heavyArmor
        else -> false
    }
    return if (entitled) Math.addExact(base, 10) else base
}

internal fun PartyChallenge.atInitiative(game: CampaignSessionV2, engine: CampaignBattle): PartyChallenge {
    val sheets = sheets(game, engine)
    return copy(
        heroes = heroes.map { entry ->
            require(entry.speed == 30 || entry.speed == 35)
            game.requireSpeciesSpeed(entry.initial.hero, entry.speed)
            entry.copy(speed = sheets.getValue(ActorId(entry.initial.hero)).openingSpeed(entry.speed))
        },
    )
}

internal fun CharacterSheet.requireRecordedSpeed(speed: Int) {
    if (speed == 40 || speed == 45) require(openingSpeed(speed - 10) == speed)
}
