package ai.aetherion.server

/** Client locale is presentation data. Never infer it from names or include it in the TACTIC prompt. */
internal fun CampaignCommand.battleLanguage(): RuleLanguage =
    if (input.has("promptLocale")) RuleLanguage.valueOf(text("promptLocale")) else RuleLanguage.RU

private val selfOrdersEn = mapOf(
    "RAGE" to "enter Rage for a Bonus Action and one use",
    "EXTEND_RAGE" to "extend Rage for a Bonus Action without using another charge",
    "ACTION_SURGE" to "spend one use of Action Surge for an extra action other than Magic",
    "SECOND_WIND" to "spend a Bonus Action and one use of Second Wind",
    "DISENGAGE" to "take the Disengage action",
    "DASH" to "take the Dash action",
    "DODGE" to "take the Dodge action",
    "STAND" to "spend movement to stand up",
    "END_TURN" to "end your turn",
    "END_ELDRITCH_BLAST" to "leave the remaining Eldritch Blast beams unused",
) + bonusPhrasesEn

private val duelOrdersEn = mapOf(
    "RECKLESS_STRIKE" to "use Reckless Attack with an Unarmed Strike",
    "RECKLESS_WEAPON" to "use Reckless Attack with your weapon",
    "RECKLESS_WEAPON_2H" to "use Reckless Attack with your weapon in two hands",
    "STRIKE" to "make an Unarmed Strike",
    "WEAPON" to "attack with your weapon",
    "WEAPON_2H" to "attack with your weapon in two hands",
    "APPROACH" to "step closer",
    "RETREAT" to "step away",
    "CURE_SELF" to "spend an action and a spell slot to heal yourself",
)

private val aimedOrdersEn = mapOf(
    "WEAPON" to "attack with your weapon",
    "WEAPON_2H" to "attack with your weapon in two hands",
    "STRIKE" to "make an Unarmed Strike",
    "RETREAT" to "step away",
    "APPROACH" to "step closer",
    "HEALING_WORD" to "spend a Bonus Action and a spell slot on Healing Word",
    "RAY_OF_FROST" to "use an action to cast Ray of Frost without a spell slot",
    "SHOCKING_GRASP" to "use an action to cast Shocking Grasp without a spell slot",
    "FIRE_BOLT" to "use an action to cast Fire Bolt without a spell slot",
    "ELDRITCH_BLAST" to "use an action to cast Eldritch Blast without a spell slot",
    "POISON_SPRAY" to "use an action to cast Poison Spray without a spell slot",
    "SACRED_FLAME" to "use an action to cast Sacred Flame without a spell slot (Dexterity save)",
    "CURE" to "spend an action and a spell slot on Cure Wounds",
    "SAP" to "attack with Sap",
    "SLOW" to "attack with Slow",
    "VEX" to "attack with Vex",
    "TOPPLE" to "attack with Topple",
    "PUSH5" to "attack and push 5 feet",
    "PUSH10" to "attack and push 10 feet",
    "SAP_2H" to "attack two-handed with Sap",
    "TOPPLE_2H" to "attack two-handed with Topple",
    "PUSH5_2H" to "attack two-handed and push 5 feet",
    "PUSH10_2H" to "attack two-handed and push 10 feet",
)

internal fun duelClarificationEn(proposal: BattleOrder?): String {
    val action = proposal?.name?.let {
        selfOrdersEn[it] ?: duelOrdersEn[it]
            ?: gridStepPhrase(it, RuleLanguage.EN) ?: monkPrompt(it, RuleLanguage.EN)
    }
        ?: return "Please clarify one available combat action."
    return "Do you want to $action? Nothing has happened yet. Select an action or clarify your intent."
}

internal fun partyPromptEn(key: String?, targetName: (String) -> String?): String {
    val ask = "Please clarify the action and its target."
    if (key == null) return ask
    attackHelpPrompt(key, targetName, RuleLanguage.EN)?.let { return it }
    stabilizationPrompt(key, targetName, RuleLanguage.EN)?.let { return it }
    if (CampaignSpell.byOrder(key.substringBefore(':'))?.resolution is DartVolley) {
        return missilePrompt(key, targetName, RuleLanguage.EN)
            ?: ask
    }
    healingSlotPrompt(key, targetName, RuleLanguage.EN)?.let { return it }
    (selfOrdersEn[key] ?: partyMovePhrase(key, RuleLanguage.EN))?.let { return "Do you want to $it?" }
    return aimedPartyPromptEn(key, targetName, ask)
}

private fun aimedPartyPromptEn(key: String, targetName: (String) -> String?, ask: String): String {
    val kind = key.substringBefore(':')
    val action = aimedOrdersEn[kind.removePrefix(RECKLESS_PREFIX)] ?: monkPrompt(kind, RuleLanguage.EN) ?: return ask
    val id = key.substringAfter(':', "").takeIf { it.isNotBlank() } ?: return ask
    val name = targetName(id)?.takeIf { it.isNotBlank() } ?: return ask
    val risk = if (kind.startsWith(RECKLESS_PREFIX)) "use Reckless Attack and " else ""
    return "Do you want to $risk$action? Target: $name."
}
