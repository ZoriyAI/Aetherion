package ai.aetherion.server

internal val bonusPhrasesRu = mapOf(
    "CUNNING_DASH" to "использовать Хитрое действие для Рывка, потратив бонусное действие",
    "CUNNING_DISENGAGE" to "использовать Хитрое действие для Отхода, потратив бонусное действие",
    "PATIENT_DEFENSE" to "использовать Терпеливую оборону для Отхода, потратив бонусное действие без очков сосредоточенности",
    "PATIENT_DEFENSE_FOCUS" to
        "использовать Терпеливую оборону для Отхода и Уклонения, потратив бонусное " +
        "действие и 1 очко сосредоточенности",
    "STEP_OF_WIND" to "использовать Поступь ветра для Рывка, потратив бонусное действие без очков сосредоточенности",
    "STEP_OF_WIND_FOCUS" to
        "использовать Поступь ветра для Рывка и Отхода с удвоением дальности " +
        "прыжков на этот ход, потратив бонусное действие и 1 очко сосредоточенности",
)

internal val bonusPhrasesEn = mapOf(
    "CUNNING_DASH" to "spend a Bonus Action on Cunning Action to Dash",
    "CUNNING_DISENGAGE" to "spend a Bonus Action on Cunning Action to Disengage",
    "PATIENT_DEFENSE" to "spend a Bonus Action on Patient Defense to Disengage without Focus Points",
    "PATIENT_DEFENSE_FOCUS" to "spend a Bonus Action and 1 Focus Point on Patient Defense to Disengage and Dodge",
    "STEP_OF_WIND" to "spend a Bonus Action on Step of the Wind to Dash without Focus Points",
    "STEP_OF_WIND_FOCUS" to
        "spend a Bonus Action and 1 Focus Point on Step of the Wind to Dash, " +
        "Disengage, and double jump distance for this turn",
)

/** Keep doubts and negations out of the payment and negotiation paths. Only BATTLE can spend. */
private val features = mapOf(
    "CUNNING" to Regex("""(?iuU)\b(?:хитр\p{L}* действи\p{L}*|cunning action)\b"""),
    "PATIENT_DEFENSE" to Regex("""(?iuU)\b(?:терпелив\p{L}* (?:оборон|защит)\p{L}*|patient defen[sc]e)\b"""),
    "STEP_OF_WIND" to Regex("""(?iuU)\b(?:поступ\p{L}* ветра|step of the wind)\b"""),
)

internal fun CampaignSessionV2.reviewBonusOrder(line: HeroLine, proposed: String?): String? {
    if (proposed == null) return null
    val words = SceneResidents.normalizeName(line.words)
    val mentioned = features.filterValues { it.containsMatchIn(words) }.keys
    if (mentioned.isEmpty()) return proposed
    if (proposed !in bonusMovementOrders && residents.mentioned(base.story.world, words).isNotEmpty()) return proposed
    if ('?' in words || SceneResidents.hasExclusion(words)) return null
    val feature = mentioned.singleOrNull() ?: return null
    return proposed.takeIf { it in bonusMovementOrders && it.startsWith(feature) }
}
