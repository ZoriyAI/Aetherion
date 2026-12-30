package ai.aetherion.arch

/**
 * ADR-0128 vitality fence. Exceptions describe exact existing adjudication, restoration and projection
 * expressions in one function, never whole files. [HealthAuthorityTest] also checks JVM constructor
 * identity, so imports/aliases cannot open another ActorState or HealthResolution construction site.
 * New trusted restoration sites require explicit review here; this guard cannot prove data-flow provenance.
 */
internal object HealthAuthorityPolicy {
    fun violations(path: String, source: String): List<String> {
        val parsed = HealthSource(source)
        val tokens = parsed.tokens
        return tokens.indices.flatMap { index ->
            val site = Site(path, parsed.owner(index))
            val assignment = listOfNotNull(assignmentFailure(site, parsed, index))
            (assignment + constructorFailures(site, parsed, index) + positionalCopy(parsed, index))
                .map { "$path:${tokens[index].offset}: ${site.function ?: "<initializer>"}: $it" }
        }
    }

    private fun assignmentFailure(site: Site, parsed: HealthSource, index: Int): String? {
        if (!protectedField(parsed, index)) return null
        val field = parsed.tokens[index].text
        val previous = parsed.tokens.getOrNull(index - 1)?.text
        val operation = parsed.tokens.getOrNull(index + 1)?.text
        if (previous in setOf("++", "--")) return "direct $field mutation"
        if (operation !in assignments || previous in setOf("val", "var")) return null
        if (operation != "=" || previous in setOf(".", "?.")) return "direct $field mutation"
        val allowed = Write(site, field, parsed.expression(index + 2)) in writes
        return if (allowed) null else "unowned $field write"
    }

    private fun protectedField(parsed: HealthSource, index: Int): Boolean = parsed.tokens[index].text in fields ||
        (parsed.tokens[index].text == "actor" && parsed.enclosingCall(index) == "copy")

    private fun constructorFailures(site: Site, parsed: HealthSource, index: Int): List<String> {
        val type = parsed.tokens[index].text
        if (type == "restore" &&
            (parsed.tokens.getOrNull(index - 1)?.text != "." || parsed.tokens.getOrNull(index - 2)?.text != "ActorStateCodec")
        ) {
            return emptyList()
        }
        if (type == "HealthResolution") return resolutionFailure(site, parsed, index)
        val layout = constructorLayouts[type] ?: return emptyList()
        val arguments = parsed.call(index) ?: return emptyList()
        if (declaration(parsed, index)) return emptyList()
        val actual = constructorHp(arguments, layout)
        return if (Construction(site, type, actual) in constructions) emptyList() else listOf("unowned $type vitality: $actual")
    }

    private fun resolutionFailure(site: Site, parsed: HealthSource, index: Int): List<String> {
        if (site.path == "$RULES/combat/health/CombatantHealth.kt") return emptyList()
        if (parsed.call(index) == null || declaration(parsed, index)) return emptyList()
        return listOf("unowned HealthResolution construction")
    }

    private fun declaration(parsed: HealthSource, index: Int) =
        parsed.tokens.getOrNull(index - 1)?.text in setOf("class", "fun", "interface")

    /** Explicit vitality types cannot use positional copies that conceal which HP field is replaced. */
    private fun positionalCopy(parsed: HealthSource, index: Int): List<String> {
        if (parsed.tokens[index].text != "copy") return emptyList()
        if (parsed.tokens.getOrNull(index - 1)?.text !in setOf(".", "?.")) return emptyList()
        if (!parsed.vitalityReceiver(index)) return emptyList()
        val arguments = parsed.call(index) ?: return emptyList()
        return if (arguments.any { it.getOrNull(1)?.text != "=" }) listOf("positional copy may bypass vitality ownership") else emptyList()
    }
}

private data class Site(val path: String, val function: String?)
private data class Write(val site: Site, val field: String, val expression: String)
private data class Construction(val site: Site, val type: String, val hp: List<String>)
private val fields = setOf("hp", "currentHp", "maxHp", "tempHp")
private val assignments = setOf("=", "+=", "-=", "*=", "/=", "%=", "++", "--")
private val constructorLayouts = mapOf(
    "ActorState" to listOf("id", "hp", "maxHp", "tempHp"),
    "restore" to listOf("id", "hp", "maxHp", "tempHp"),
    "withResolvedHealth" to listOf("hp", "maxHp", "tempHp"),
    "ActorRuntimeState" to listOf("hero", "armorClass", "currentHp", "maxHp", "tempHp"),
)
private const val DOMAIN = "core-domain/src/main/kotlin/ai/aetherion/domain"
private const val RULES = "core-rules/src/main/kotlin/ai/aetherion/rules"
private const val SERVER = "server-app/src/main/kotlin/ai/aetherion/server"
private const val OBSERVER = "observer-projection/src/main/kotlin/ai/aetherion/observer"

private fun constructorHp(arguments: List<List<HealthSource.Token>>, layout: List<String>): List<String> {
    val values = arguments.mapIndexed { index, argument ->
        if (argument.getOrNull(1)?.text == "=") argument[0].text to argument.drop(2).code() else layout.getOrNull(index) to argument.code()
    }.toMap()
    return layout.filter { it in fields }.map { values[it] ?: "<default>" }
}

private fun write(path: String, function: String, field: String, expression: String) =
    Write(Site(path, function), field, HealthSource(expression).tokens.code())

private val writes = setOf(
    write("$RULES/combat/health/CombatantHealth.kt", "resolve", "hp", "0"),
    write("$RULES/combat/health/CombatantHealth.kt", "damage", "hp", "(before.hp - remaining).coerceAtLeast(0)"),
    write("$RULES/combat/health/CombatantHealth.kt", "heal", "hp", "hp"),
    write("$RULES/combat/health/CombatantHealth.kt", "maximum", "hp", "minOf(maximum, before.hp)"),
    write("$RULES/combat/health/CombatantHealth.kt", "deathSave", "hp", "1"),
    write("$OBSERVER/ObserverProjection.kt", "projectEntity", "hp", "input.hp.takeIf { own }"),
    write("$OBSERVER/ObserverProjection.kt", "projectEntity", "maxHp", "input.maxHp.takeIf { own }"),
    write("$SERVER/persistence/runtime/RuntimeStateMapping.kt", "update", "currentHp", "unit.actor.hp.value"),
    write("$SERVER/persistence/runtime/RuntimeStateMapping.kt", "update", "maxHp", "unit.actor.maxHp.value"),
    write("$SERVER/persistence/runtime/RuntimeStateMapping.kt", "update", "tempHp", "unit.actor.tempHp.value"),
    write("$SERVER/rest/campaign/CampaignRest.kt", "spend", "currentHp", "step.remaining.hp.value"),
    write("$SERVER/character/progression/LevelAward.kt", "apply", "currentHp", "Math.addExact(actor.currentHp, gain)"),
    write("$SERVER/character/progression/LevelAward.kt", "apply", "maxHp", "Math.addExact(actor.maxHp, gain)"),
    write("$SERVER/combat/paladin/CampaignHandsScene.kt", "healResident", "hp", "hp.value"),
    write("$RULES/classes/wizard/ArcaneRecovery.kt", "recover", "actor", "actor"),
    write("$RULES/rest/LongRestBenefits.kt", "apply", "actor", "actor"),
    write("$RULES/rest/LongRestBenefits.kt", "shortRest", "actor", "actor"),
    write("$RULES/magic/ResourceEffects.kt", "adjustSlot", "actor", "changed"),
    write(
        "$RULES/combat/engine/Combatant.kt",
        "changeConcentration",
        "actor",
        "actor.withConcentration(if (actor.hp.value == 0) emptyList() else spells)",
    ),
    write(
        "$RULES/combat/engine/Combatant.kt",
        "applyHealth",
        "actor",
        "actor.withResolvedHealth(HitPoints(result.hp), HitPoints(result.maximum), HitPoints(result.temporary))" +
            ".withConcentration(if (result.hp == 0) emptyList() else actor.activeConcentrations)",
    ),
    write("$RULES/combat/engine/CombatantTransitions.kt", "reidentified", "actor", "actor.withId(id)"),
    write(
        "$SERVER/combat/paladin/CampaignHandsScene.kt",
        "afterTreatment",
        "hp",
        "healedHp(HitPoints(resident.hp), HitPoints(resident.maxHp), healed).value",
    ),
)

private fun construction(
    path: String,
    function: String,
    hp: String,
    max: String,
    temporary: String = "<default>",
    type: String = "restore",
) = Construction(Site(path, function), type, listOf(hp, max, temporary).map { HealthSource(it).tokens.code() })

/** Resource/concentration adapters preserve the three HP fields; other sites restore or create a validated snapshot. */
private val constructions = setOf(
    construction(
        "$RULES/combat/engine/Combatant.kt",
        "applyHealth",
        "HitPoints(result.hp)",
        "HitPoints(result.maximum)",
        "HitPoints(result.temporary)",
        type = "withResolvedHealth",
    ),
    construction("$DOMAIN/campaign/ActorStateCodec.kt", "restore", "hp", "maxHp", "tempHp", "ActorState"),
    construction("$DOMAIN/campaign/CampaignState.kt", "withResolvedHealth", "hp", "maxHp", "tempHp", "ActorState"),
    construction("$DOMAIN/campaign/CampaignState.kt", "withConcentration", "hp", "maxHp", "tempHp", "ActorState"),
    construction("$DOMAIN/campaign/CampaignState.kt", "withResolvedSlots", "hp", "maxHp", "tempHp", "ActorState"),
    construction("$DOMAIN/campaign/CampaignState.kt", "withId", "hp", "maxHp", "tempHp", "ActorState"),
    construction(
        "$SERVER/persistence/runtime/RuntimeStateMapping.kt",
        "toCombatant",
        "HitPoints(currentHp)",
        "HitPoints(maxHp)",
        "HitPoints(tempHp)",
    ),
    construction("$SERVER/rest/trials/LongRestRecord.kt", "start", "HitPoints(hp)", "HitPoints(maximum)", "HitPoints(temporary)"),
    construction("$SERVER/travel/routes/RouteRecord.kt", "fighter", "HitPoints(hp)", "HitPoints(maxHp)", "HitPoints(temporary)"),
    construction(
        "$SERVER/combat/encounters/CampaignBattleProfile.kt",
        "unit",
        "HitPoints((hp ?: maximumHp).also { require(it in 1..maximumHp) })",
        "HitPoints(maximumHp)",
    ),
    construction("$SERVER/inventory/items/ItemSession.kt", "prepare", "hp", "hp"),
    construction("$SERVER/character/sheet/CharacterSheet.kt", "actorState", "currentHp", "maximumHp"),
    construction(
        "$SERVER/persistence/snapshot/SnapshotState.kt",
        "decodeActor",
        "HitPoints(row.integer(\"hp\"))",
        "HitPoints(row.integer(\"maxHp\"))",
        "HitPoints(row.integer(\"tempHp\"))",
    ),
    construction("$SERVER/runtime/replay/ReplayBreath.kt", "initial", "facts.hitPoints", "facts.hitPoints"),
    construction("$SERVER/runtime/replay/ReplayBreath.kt", "initial", "hp", "hp"),
    construction("$SERVER/runtime/replay/ReplayStrike.kt", "initial", "hp", "hp"),
    Construction(
        Site("$SERVER/persistence/runtime/RuntimeStateMapping.kt", "fresh"),
        "ActorRuntimeState",
        List(2) { "sheet.maximumHp.value" } + "0",
    ),
)
