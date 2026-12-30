package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.AbilityRoll
import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.domain.modifier
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DamageDiceRule
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine

/**
 * ADR-0039 field policy admits the fingerprinted SRD 5.2.1 p275 baseline directly from SQLite.
 * The row remains REFERENCE. No action, Training trait or prose from it is executed.
 */
internal class CampaignBattleProfile(
    catalog: SqliteCatalogAdapter,
    private val weapons: CampaignWeapons = CampaignWeapons(catalog),
    val cure: CampaignBattleCure = CampaignBattleCure(catalog),
    val casting: CampaignCasting = CampaignCasting(catalog),
) {
    val npc = ActorId("npc")
    val path = SightLine(Cover.NONE, false)
    private val baseline = CampaignCommonerBaselinePolicy.read(catalog.findRecord(CampaignCommonerBaselinePolicy.KEY))
    val npcSpeed = baseline.walk
    val npcIntelligence: Int = baseline.intelligence

    val maximumHp = baseline.hitPoints

    fun trainedMastery(sheet: CharacterSheet): WeaponMastery? {
        val held = sheet.held ?: return null
        require(held.owner == sheet.hero.raw)
        return if (held.id in sheet.trainedWeapons) weapons.mastery(sheet.basis, held.id) else null
    }

    fun armed(sheet: CharacterSheet) = sheet.held?.let { it.owner == sheet.hero.raw && weapons.supports(it) } == true

    fun martialArts(sheet: CharacterSheet): Boolean = sheet.basis == ClassBasis.MONK &&
        sheet.armor == null &&
        !sheet.shield &&
        (sheet.held == null || (armed(sheet) && weapons.monkWeapon(sheet.held)))

    fun finesse(sheet: CharacterSheet) = armed(sheet) && weapons.finesse(requireNotNull(sheet.held))

    fun versatile(sheet: CharacterSheet) = armed(sheet) && weapon(sheet).twoHandedStrike != null

    fun weapon(sheet: CharacterSheet, twoHands: Boolean = false): MeleeOption {
        val held = requireNotNull(sheet.held)
        require(held.owner == sheet.hero.raw)
        val weapon = weapons.resolve(sheet, held.id, held.ability)
        val strike = if (twoHands) requireNotNull(weapon.twoHandedStrike) else weapon.strike
        val diceRule = if (sheet.fightingStyle == FightingStyle.GREAT_WEAPON_FIGHTING && weapon.twoHandedStrike != null) {
            DamageDiceRule.GREAT_WEAPON_FIGHTING
        } else {
            DamageDiceRule.AS_ROLLED
        }
        return MeleeOption(
            sheet.hero,
            Feet(5),
            path,
            weapon.attackBonus,
            strike,
            weapon.damageModifier,
            twoHandedStrike = weapon.twoHandedStrike,
            damageDiceRule = if (twoHands) diceRule else DamageDiceRule.AS_ROLLED,
            twoHandedDamageDiceRule = diceRule,
            attackAbility = CheckAbility.valueOf(held.ability),
        )
    }

    fun unit(origin: Point3, hp: Int? = null): Combatant = CombatantFactory.assemble(
        ActorStateCodec.restore(npc, HitPoints((hp ?: maximumHp).also { require(it in 1..maximumHp) }), HitPoints(maximumHp)),
        ArmorClass(baseline.armorClass),
        origin.copy(x = origin.x + 5.0),
        0.0,
        resources = listOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION).associate { Resource(it) to Counter(1, 1) },
    )

    fun dexterity(sheet: CharacterSheet, actor: ActorId): Int =
        if (actor == npc) AbilityScore(baseline.dexterity).modifier() else sheet.abilityModifier(CheckAbility.DEX)

    fun strength(sheet: CharacterSheet, actor: ActorId): Int =
        if (actor == npc) AbilityScore(baseline.strength).modifier() else sheet.abilityModifier(CheckAbility.STR)

    fun attackBonus(sheet: CharacterSheet, actor: ActorId): Int = if (actor == npc) {
        AbilityRoll(strength(sheet, actor), npcProficiency()).trainedBonus
    } else {
        sheet.roll(CheckAbility.STR).trainedBonus
    }

    /** Monster proficiency follows the CR table; only the reviewed CR 0 baseline is admitted. */
    private fun npcProficiency(): Int = when (baseline.challengeRating) {
        0.0 -> 2
        else -> error("Unreviewed commoner challenge rating")
    }

    fun strike(sheet: CharacterSheet, actor: ActorId) = WeaponStrike(DamageType.BLUDGEONING, null, 1 + strength(sheet, actor))

    fun option(sheet: CharacterSheet, actor: ActorId) =
        MeleeOption(actor, Feet(5), path, attackBonus(sheet, actor), strike(sheet, actor), 0, attackAbility = CheckAbility.STR)
}
