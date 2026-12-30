package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CreatureSize
import ai.aetherion.domain.CreatureType
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MaterialId
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.SpellSchool
import ai.aetherion.domain.WeaponCategory
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import java.math.BigDecimal

/** A query selects blueprints. It never grants a thing, reveals a campaign object or runs its mechanics. */
sealed interface CatalogFilter {
    data class Term(val field: String, val code: String) : CatalogFilter
    data class Range(val field: String, val min: BigDecimal? = null, val max: BigDecimal? = null) : CatalogFilter {
        init {
            require(min != null || max != null)
            require(min == null || max == null || min <= max)
        }
    }
    data class All(val children: List<CatalogFilter>) : CatalogFilter
    data class AnyOf(val children: List<CatalogFilter>) : CatalogFilter
    data class Not(val child: CatalogFilter) : CatalogFilter
}

data class CatalogText(val name: String, val description: String)

interface CatalogSearch {
    /** Empty value sets identify numeric measures, never free text. */
    val dictionary: Map<String, Set<String>>
    val languages: Map<String, String>

    fun find(filter: CatalogFilter, includeReferences: Boolean = false): List<BlueprintId>

    fun text(id: BlueprintId, locale: String): CatalogText
}

enum class CatalogFlag {
    ADDS_DEX_MOD,
    IS_BONUS_AC,
    STEALTH_DISADVANTAGE,
    RITUAL,
    CONCENTRATION,
    HOVER,
    ;

    val field get() = name.lowercase()

    operator fun invoke(value: Boolean) = CatalogFilter.Term(field, value.toString())
}

enum class CatalogMeasure {
    BASE_COST_CP,
    WEIGHT_LB,
    BASE_AC,
    DEX_MOD_CAP,
    STR_MINIMUM,
    RANGE_NORMAL_FT,
    RANGE_LONG_FT,
    LEVEL,
    CR,
    AC,
    HP,
    XP,
    WALK_FT,
    SWIM_FT,
    FLY_FT,
    CLIMB_FT,
    BURROW_FT,
    ;

    val field get() = name.lowercase()

    fun between(min: BigDecimal? = null, max: BigDecimal? = null) = CatalogFilter.Range(field, min, max)
}

/** One mapping per enum. Never a database row number, an enum ordinal or a display label. */
class CatalogAxis<T : Enum<T>> internal constructor(val field: String, values: List<T>, encode: (T) -> String) {
    private val codes = values.associateWith(encode)
    val terms = codes.values.toSet()

    init {
        require(terms.size == values.size)
    }

    operator fun invoke(value: T) = CatalogFilter.Term(field, codes.getValue(value))
}

object CatalogKeys {
    val domain = CatalogAxis("domain", CatalogDomain.entries) { "domain:" + it.name.lowercase() }
    val creature = CatalogAxis("creature_type", CreatureType.entries) { "ctype:" + it.name.lowercase() }
    val size = CatalogAxis("size", CreatureSize.entries) { "size:" + it.name.lowercase() }
    val damage = CatalogAxis("damage_type", DamageType.entries) { "dmg:" + it.name.lowercase() }
    val school = CatalogAxis("spell_school", SpellSchool.entries) { "school:" + it.name.lowercase() }
    val magic = CatalogAxis("magic_nature", MagicNature.entries) { it.name.lowercase() }
    val property = CatalogAxis("weapon_property", WeaponProperty.entries) { it.name.lowercase().replace('_', '-') }
    val mastery = CatalogAxis("mastery", WeaponMastery.entries) { it.name.lowercase() }
    val spellClass = CatalogAxis("spell_class", SpellClass.entries) { it.name.lowercase() }
    val component = CatalogAxis("spell_component", SpellComponent.entries) { it.name }
    val axes = listOf(domain, creature, size, damage, school, magic, property, mastery, spellClass, component)

    fun material(value: MaterialId) = CatalogFilter.Term("material", value.raw)

    fun weaponCategory(value: WeaponCategory) = category(CatalogDomain.WEAPON, value.name.lowercase())

    fun category(domain: CatalogDomain, code: String) = CatalogFilter.Term("category", domain.name.lowercase() + ":" + code)
}
