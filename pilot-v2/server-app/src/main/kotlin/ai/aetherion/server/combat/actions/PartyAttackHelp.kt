package ai.aetherion.server

import ai.aetherion.domain.ActorId

/**
 * Trusted side snapshot for Help's admission and execution (ADR-0154).
 * The encounter owns allegiance; the core owns range, action cost, eligibility and expiry.
 * No client-supplied ally identity can change this set, and the helper remains a member.
 */
internal fun CampaignBattleFrame.attackHelpSide(heroes: Set<ActorId>): Set<ActorId> =
    if (order.current in heroes) heroes else state.fighters.keys - heroes

/** Explains only a proposed target-bound Help; neither narration nor translation spends its action. */
internal fun attackHelpPrompt(key: String, targetName: (String) -> String?, language: RuleLanguage): String? {
    if (key.substringBefore(':') != "HELP_ATTACK") return null
    val target = key.substringAfter(':', "").takeIf { it.isNotBlank() }?.let(targetName) ?: return null
    return when (language) {
        RuleLanguage.RU ->
            "Потратить действие и отвлечь противника $target в пределах 5 футов? " +
                "Первый союзник, атакующий этого противника до начала вашего следующего хода, " +
                "получит преимущество на этот бросок атаки."
        RuleLanguage.EN ->
            "Spend an action to distract $target within 5 feet? " +
                "The first ally to attack that enemy before the start of your next turn " +
                "has Advantage on that attack roll."
    }
}

/** Describes the declared mundane Help attempt without resolving or promising its Wisdom (Medicine) check. */
internal fun stabilizationPrompt(key: String, targetName: (String) -> String?, language: RuleLanguage): String? {
    if (key.substringBefore(':') != "HELP_STABILIZE") return null
    val target = key.substringAfter(':', "").takeIf { it.isNotBlank() }?.let(targetName) ?: return null
    return when (language) {
        RuleLanguage.RU ->
            "Потратить действие и попытаться стабилизировать союзника $target в пределах 5 футов? " +
                "Проверка Мудрости (Медицина), Сл 10. Действие расходуется при любом результате; хиты не восстанавливаются."
        RuleLanguage.EN ->
            "Spend an action to try to stabilize $target within 5 feet? " +
                "Wisdom (Medicine) check, DC 10. The action is spent on either result; no Hit Points are restored."
    }
}
