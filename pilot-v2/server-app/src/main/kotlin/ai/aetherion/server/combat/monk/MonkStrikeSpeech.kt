package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.MonkCost

/** These words only suppress ambiguous proposals. They never select, pay or roll an attack. */
private val flurryMention = Regex("""(?iuU)\b(?:шквал\p{L}* удар\p{L}*|flurry of blows)\b""")
private val followMention = Regex("""(?iuU)\b(?:втор\p{L}* удар\p{L}*|second (?:strike|blow|attack))\b""")
private val refusal = Regex("""(?iuU)\b(?:отказ\p{L}*|передумал\p{L}*|отмен\p{L}*|cancel|decline|stop|never|don’t)\b""")

internal fun reviewMonkStrike(line: HeroLine, suggestion: String?): String? {
    if (suggestion == null) return null
    val words = SceneResidents.normalizeName(line.words)
    val proposed = monkOrdersByKey[suggestion.substringBefore(':')]?.let(monkChoices::getValue)
    val flurry = flurryMention.containsMatchIn(words)
    if (!flurry && proposed == null) return suggestion
    if (uncertain(words)) return null
    if (proposed == null) return null
    val second = followMention.containsMatchIn(words)
    return suggestion.takeIf { proposed.cost.matchesStrike(flurry, second) }
}

private fun MonkCost.matchesStrike(flurry: Boolean, second: Boolean) = when (this) {
    MonkCost.FLURRY -> flurry && !second
    MonkCost.FOLLOW -> second
    else -> !flurry
}

private fun uncertain(words: String) = '?' in words || SceneResidents.hasExclusion(words) || refusal.containsMatchIn(words)

internal fun monkPrompt(key: String?, language: RuleLanguage): String? {
    val choice = monkOrdersByKey[key]?.let(monkChoices::getValue) ?: return null
    return if (language == RuleLanguage.RU) choice.russian() else choice.english()
}

private fun MonkChoice.russian(): String {
    val start = cost.russianStart()
    val grip = when {
        twoHands -> "оружием в двух руках"
        weapon -> "оружием в одной руке"
        else -> "без оружия"
    }
    val stat = if (ability == CheckAbility.DEX) "Ловкость" else "Сила"
    val formula = if (die) "кость боевых искусств" else "обычный урон"
    return "$start ($grip, $stat, $formula)"
}

private fun MonkChoice.english(): String {
    val start = cost.englishStart()
    val grip = when {
        twoHands -> "weapon in two hands"
        weapon -> "weapon in one hand"
        else -> "unarmed"
    }
    val stat = if (ability == CheckAbility.DEX) "Dexterity" else "Strength"
    val formula = if (die) "Martial Arts die" else "normal damage"
    return "$start ($grip, $stat, $formula)"
}

private fun MonkCost.russianStart() = when (this) {
    MonkCost.ACTION -> "потратить действие на удар"
    MonkCost.BONUS -> "потратить бонусное действие на удар без расхода очков сосредоточенности"
    MonkCost.FLURRY -> "начать Шквал ударов за бонусное действие и 1 очко сосредоточенности"
    MonkCost.FOLLOW -> "нанести второй удар Шквала без дополнительного расхода"
}

private fun MonkCost.englishStart() = when (this) {
    MonkCost.ACTION -> "use your action for a strike"
    MonkCost.BONUS -> "make a Bonus Action strike without spending Focus Points"
    MonkCost.FLURRY -> "start Flurry of Blows for a Bonus Action and 1 Focus Point"
    MonkCost.FOLLOW -> "make the second Flurry strike at no extra cost"
}
