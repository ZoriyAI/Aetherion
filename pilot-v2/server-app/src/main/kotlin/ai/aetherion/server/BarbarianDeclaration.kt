package ai.aetherion.server

/** Only a complete player declaration can authorize a roll or expenditure. TACTIC never completes it. */
private val enteringRage = Regex("""(?:я )?(?:впадаю|вхожу) в ярость|(?:я )?(?:использую|активирую) ярость|i (?:enter|use|activate) rage""")
private val extendingRage = Regex("""(?:я )?продлеваю ярость|i extend (?:my )?rage""")
private val russianAttack = Regex("""(?:я )?безрассудно (?:атакую|бью) (.+?) (без оружия|оружием(?: одной рукой| двумя руками)?)""")
private val englishAttack = Regex("""i recklessly attack (.+?) (unarmed|with my weapon(?: in (?:one hand|two hands))?)""")

private fun normalizeSpoken(text: String) = SceneResidents.normalizeName(text).lowercase()

private fun HeroLine.declaration(): String? {
    if (kind != MoveKind.FREE || thread != null) return null
    return normalizeSpoken(words).removeSuffix(".").removeSuffix("!")
}

internal fun CampaignSessionV2.spokenRage(line: HeroLine): BattleOrder? {
    val request = line.declaration() ?: return null
    return when {
        enteringRage.matches(request) -> BattleOrder.RAGE
        extendingRage.matches(request) -> BattleOrder.EXTEND_RAGE
        else -> namedRage(request)
    }
}

// Never treat a setting's bare noun (which can also name a person or object) as a command.
private fun CampaignSessionV2.namedRage(request: String): BattleOrder? {
    val personal = base.sheets[base.active]?.featureNames.orEmpty()
    val names = base.story.group.worldTerms?.names.orEmpty() + personal
    val label = names["RAGE"]?.let(::normalizeSpoken) ?: return null
    if (names.values.count { normalizeSpoken(it) == label } != 1) return null
    return when (request) {
        "использую умение $label", "активирую умение $label", "i use the feature $label" -> BattleOrder.RAGE
        "продлеваю умение $label", "i extend the feature $label" -> BattleOrder.EXTEND_RAGE
        else -> null
    }
}

internal fun CampaignSessionV2.declaredBattleOrder(line: HeroLine, legal: List<*>, duel: ResidentKey? = null): String? {
    val request = line.declaration() ?: return null
    spokenRage(line)?.let { return it.name.takeIf(legal::contains) }
    val attack = russianAttack.matchEntire(request) ?: englishAttack.matchEntire(request) ?: return null
    val (name, method) = attack.destructured
    val target = declaredResident(name) ?: return null
    if (duel != null && target != duel) return null
    val suffix = if (duel == null) ":" + target.instance else ""
    return attackOrders(method).map { RECKLESS_PREFIX + it + suffix }.singleOrNull { it in legal }
}

private fun attackOrders(method: String) = when (method) {
    "без оружия", "unarmed" -> listOf("STRIKE")
    "оружием двумя руками", "with my weapon in two hands" -> listOf("WEAPON_2H")
    "оружием одной рукой", "with my weapon in one hand" -> listOf("WEAPON")
    "оружием", "with my weapon" -> listOf("WEAPON", "WEAPON_2H")
    else -> emptyList()
}

private fun CampaignSessionV2.declaredResident(name: String): ResidentKey? {
    // Disambiguate before range/availability filtering, including heroes and residents outside this fight.
    if (base.story.group.heroes.any { name in addressForms(it.character) }) return null
    return residents.keys().singleOrNull { name in addressForms(residents.person(it, base.story.world)) }
}

private fun addressForms(person: String): Set<String> {
    val name = normalizeSpoken(person)
    val ending = when (name.lastOrNull()) {
        'а' -> "у"
        'я', 'й' -> if (name.endsWith('я')) "ю" else "я"
        else -> return setOf(name)
    }
    return setOf(name, name.dropLast(1) + ending)
}
