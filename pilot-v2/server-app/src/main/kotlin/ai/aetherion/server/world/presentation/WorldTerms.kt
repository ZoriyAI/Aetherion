package ai.aetherion.server

import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.databind.DeserializationContext
import com.fasterxml.jackson.databind.JsonDeserializer
import com.fasterxml.jackson.databind.JsonNode

/**
 * Closed identity boundary for [WorldTerms], derived from implemented rule families and reviewed weapon identities.
 *
 * Entries authorize presentation aliases only. Neither membership nor a localized value selects a rule, grants an
 * action or changes a quantity. Optional [WorldActionAppearance] keys are separate from personal [featureKeys].
 */
internal object WorldTermKeys {
    private val weapons = listOf(
        "battleaxe", "blowgun", "club", "dagger", "dart", "flail", "glaive", "greataxe", "greatclub", "greatsword",
        "halberd", "hand-crossbow", "handaxe", "heavy-crossbow", "javelin", "lance", "light-crossbow", "light-hammer",
        "longbow", "longsword", "mace", "maul", "morningstar", "musket", "pike", "pistol", "quarterstaff", "rapier",
        "scimitar", "shortbow", "shortsword", "sickle", "sling", "spear", "trident", "war-pick", "warhammer", "whip",
    )

    // One ordered identity source owns both admission and advisory grouping. Earlier families own shared keys.
    private val families: Map<String, String> = buildMap {
        fun admit(family: String, keys: List<String>) {
            keys.forEach { key -> if (key !in this) put(key, family) }
        }
        admit("CLASS", ClassBasis.entries.map { "class${it.name}" })
        admit("SKILL", Skill.entries.map { it.name })
        admit("SPELL", CampaignSpell.entries.map { it.id } + CampaignSpell.touchHealing.id)
        admit("BACKGROUND", CharacterSheetBackground.entries.map { it.name })
        admit("FEATURE", ClassBasis.entries.flatMap(::featureKeys))
        admit("ACTION", WorldActionAppearance.entries.map { it.name })
        admit("WEAPON", weapons.map { "weapon:$it" })
        admit("ARMOR", HeroArmor.entries.map { if (it == HeroArmor.SHIELD) "shield" else it.name })
    }
    val allowed: Set<String> = families.keys

    /** Descriptive family from the same closed source as [allowed], never derived from a localized alias. */
    fun family(key: String): String = families.getValue(key)
}

private val termLabel = Regex("[\\p{L}\\p{M}]+(?:[ '\u2019-][\\p{L}\\p{M}]+)*")

/**
 * A campaign's selected world vocabulary and optional creative context, persisted with [Company].
 *
 * Keys are stable identities from [WorldTermKeys]; values are validated public labels rather than mechanical input.
 * [WorldLore] references describe inspiration, not rule authority. Class portraits and lore must match the same class
 * label instead of introducing a competing identity.
 *
 * @property appearances Optional descriptions of applied actions. When present, they cover exactly the named non-class
 * keys under [requireAppearances]. Absence is valid for older worlds and does not request regeneration.
 */
@JvmRecord
@com.fasterxml.jackson.databind.annotation.JsonDeserialize(using = WorldTermsReader::class)
internal data class WorldTerms(
    val locale: String,
    val names: Map<String, String>,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val lore: Map<ClassBasis, WorldLore>? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val setting: WorldSetting? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val species: Map<HeroSpecies, SpeciesPrototype>? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val portraits: Map<ClassBasis, ClassPortrait>? = null,
    @get:com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    val appearances: Map<String, String>? = null,
) {
    init {
        require(locale in setOf("RU", "EN") && names.size <= 144)
        names.forEach { (key, value) ->
            require(key in WorldTermKeys.allowed)
            value.publicLine(60)
            require(value.any { it.isLetter() } && termLabel.matches(value))
        }
        species?.let(::requireSpeciesPrototypes)
        appearances?.let { requireAppearances(locale, names, it) }
        portraits?.let { entries ->
            require(entries.isNotEmpty() && entries.keys.all { "class${it.name}" in names })
            entries.forEach { (basis, portrait) -> lore?.get(basis)?.let { require(it.hook == portrait.hook) } }
        }
        lore?.let { entries ->
            require(entries.size in 1..ClassBasis.entries.size)
            entries.forEach { (basis, entry) -> require(entry.title == names["class${basis.name}"]) }
        }
    }
}

/**
 * Reads the same validated [WorldTerms] shape for command input and stored snapshots.
 * Missing or null vocabulary remains absent; unknown fields and identities are rejected rather than normalized.
 */
internal fun readWorldTerms(node: JsonNode?): WorldTerms? {
    if (node == null || node.isNull) return null
    require(
        node.isObject &&
            node.fieldNames().asSequence().toSet() - setOf("lore", "setting", "species", "portraits", "appearances") ==
            setOf("locale", "names"),
    )
    val locale = requireNotNull(node.path("locale").textValue())
    val names = node.path("names")
    require(names.isObject && names.size() <= 144)
    return WorldTerms(
        locale,
        names.fields().asSequence().associate { (key, value) -> key to requireNotNull(value.textValue()) },
        node.get("lore")?.let(::readWorldLore),
        node.get("setting")?.let(::readWorldSetting),
        node.get("species")?.let(::readSpeciesPrototypes),
        node.get("portraits")?.let(::readClassPortraits),
        node.get("appearances")?.let(::readAppearances),
    )
}

/** Routes direct DTO deserialization through [readWorldTerms], preserving the command and snapshot validation boundary. */
internal class WorldTermsReader : JsonDeserializer<WorldTerms>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): WorldTerms =
        requireNotNull(readWorldTerms(context.readTree(parser)))
}

/**
 * Reads [Company] records that predate optional [WorldTerms] without weakening required creator-property checks.
 * Legacy records retain their original absence of vocabulary; this reader does not create a replacement world.
 */
internal class CompanyReader : JsonDeserializer<Company>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): Company {
        val node = context.readTree(parser)
        require(node.isObject)
        val keys = node.fieldNames().asSequence().toSet()
        require(keys - "worldTerms" == setOf("starter", "premise", "heroes"))
        val heroes = node.path("heroes")
        require(heroes.isArray)
        return Company(
            requireNotNull(node.path("starter").textValue()),
            requireNotNull(node.path("premise").textValue()),
            heroes.map { trialJson.treeToValue(it, TrialHero::class.java) },
            readWorldTerms(node.get("worldTerms")),
        )
    }
}

/**
 * Projects a bounded vocabulary for the current speaker without changing the stored [Company].
 * Mention matching selects descriptive prompt context only; it must never be reused to select executable mechanics.
 * The speaker's class is pinned outside [PortfolioPlanner]; only the seven existing alias slots compete for family
 * coverage. Unavailable or unhelpful advice preserves the historical dictionary-order projection.
 */
internal fun Company.narrationGroup(line: HeroLine, planner: PortfolioPlanner = AdvisoryPortfolio): Company {
    val terms = worldTerms ?: return this
    val ownClass = heroes.single { it.seat == line.seat }.basis
    val ownKey = "class${ownClass.name}"
    val mentions = terms.names.keys.filterNot { it.startsWith("class") }.filter { key ->
        line.words.contains(key, ignoreCase = true) || line.words.contains(terms.names.getValue(key), ignoreCase = true)
    }
    val selected = planner.select(
        PlanningScope.NARRATION,
        mentions,
        limit = 7,
        familyLimit = 7,
        family = WorldTermKeys::family,
        topic = { it },
        identity = { it },
        fallback = mentions.take(7),
    )
    val relevant = (listOf(ownKey) + selected).toSet()
    return copy(worldTerms = terms.selected(relevant, setOf(ownClass)))
}

/**
 * Supplies bounded class, spell and skill context to world drafting and evening generation.
 * [ArchitectVocabulary] selects descriptive aliases from existing rule relationships; every chosen class stays
 * pinned outside the optimizer. The persisted dictionary and the players' class choices remain unchanged.
 */
internal fun Company.architectGroup(planner: PortfolioPlanner = AdvisoryPortfolio): Company {
    val terms = worldTerms ?: return this
    val classes = heroes.map { "class${it.basis.name}" }
    val selected = classes.toSet() + ArchitectVocabulary(planner).select(this)
    return copy(worldTerms = terms.selected(selected, heroes.map { it.basis }.toSet()))
}

private fun WorldTerms.selected(keys: Set<String>, classes: Set<ClassBasis>): WorldTerms {
    val selectedNames = names.filterKeys { it in keys }
    // An empty selection still carries the table language. Do not restore any out-of-scope term.
    val selectedLore = lore?.filterKeys { it in classes && "class${it.name}" in selectedNames }?.takeIf { it.isNotEmpty() }
    val descriptions = portraits?.filterKeys { it in classes && "class${it.name}" in selectedNames }?.takeIf { it.isNotEmpty() }
    val selectedLines = appearances?.filterKeys { it in selectedNames }?.takeIf { it.isNotEmpty() }
    return copy(names = selectedNames, lore = selectedLore, portraits = descriptions, appearances = selectedLines)
}
