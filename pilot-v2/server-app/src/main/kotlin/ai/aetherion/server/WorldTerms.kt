package ai.aetherion.server

import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.databind.DeserializationContext
import com.fasterxml.jackson.databind.JsonDeserializer
import com.fasterxml.jackson.databind.JsonNode

/** A closed presentation vocabulary. These aliases never select rules, objects, effects or quantities. */
internal object WorldTermKeys {
    private val weapons = listOf(
        "battleaxe", "blowgun", "club", "dagger", "dart", "flail", "glaive", "greataxe", "greatclub", "greatsword",
        "halberd", "hand-crossbow", "handaxe", "heavy-crossbow", "javelin", "lance", "light-crossbow", "light-hammer",
        "longbow", "longsword", "mace", "maul", "morningstar", "musket", "pike", "pistol", "quarterstaff", "rapier",
        "scimitar", "shortbow", "shortsword", "sickle", "sling", "spear", "trident", "war-pick", "warhammer", "whip",
    )
    val allowed: Set<String> = (
        ClassBasis.entries.map { "class${it.name}" } + Skill.entries.map { it.name } +
            CampaignSpell.entries.map { it.id } + "spell:cure-wounds" + CharacterSheetBackground.entries.map { it.name } +
            ClassBasis.entries.flatMap(::featureKeys) + weapons.map { "weapon:$it" } +
            HeroArmor.entries.map { if (it == HeroArmor.SHIELD) "shield" else it.name }
        ).toSet()
}

private val termLabel = Regex("[\\p{L}\\p{M}]+(?:[ '\u2019-][\\p{L}\\p{M}]+)*")

@JvmRecord
internal data class WorldTerms(val locale: String, val names: Map<String, String>) {
    init {
        require(locale in setOf("RU", "EN") && names.size <= 144)
        names.forEach { (key, value) ->
            require(key in WorldTermKeys.allowed)
            value.publicLine(60)
            require(value.any { it.isLetter() } && termLabel.matches(value))
        }
    }
}

internal fun readWorldTerms(node: JsonNode?): WorldTerms? {
    if (node == null || node.isNull) return null
    require(node.isObject && node.fieldNames().asSequence().toSet() == setOf("locale", "names"))
    val locale = requireNotNull(node.path("locale").textValue())
    val names = node.path("names")
    require(names.isObject && names.size() <= 144)
    return WorldTerms(locale, names.fields().asSequence().associate { (key, value) -> key to requireNotNull(value.textValue()) })
}

/** Read old records without weakening the global missing-creator-property checks. */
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

internal fun Company.narrationGroup(line: HeroLine): Company {
    val terms = worldTerms ?: return this
    val ownClass = heroes.single { it.seat == line.seat }.basis
    val relevant = terms.names.keys.filter { key ->
        key == "class${ownClass.name}" ||
            line.words.contains(key, ignoreCase = true) ||
            line.words.contains(terms.names.getValue(key), ignoreCase = true)
    }.take(8).toSet()
    return copy(worldTerms = terms.copy(names = terms.names.filterKeys { it in relevant }).takeIf { it.names.isNotEmpty() })
}

internal fun Company.architectGroup(): Company {
    val terms = worldTerms ?: return this
    val classes = heroes.map { "class${it.basis.name}" }
    val spells = terms.names.keys.filter { it.startsWith("spell:") }.take(4)
    val skills = Skill.entries.map { it.name }.filter { it in terms.names }.take(4)
    val selected = (classes + spells + skills).distinct().take(16).toSet()
    return copy(worldTerms = terms.copy(names = terms.names.filterKeys { it in selected }).takeIf { it.names.isNotEmpty() })
}
