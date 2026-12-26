package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.Skill
import ai.aetherion.rules.Trigger

@JvmRecord
internal data class CharacterCheckResult(val roll: Int, val total: Int, val success: Boolean, val dice: List<Int>)

/** Base-sheet check, not combat-state restoration. No opponent, resource expenditure or world effect is invented. */
internal fun CharacterSheet.rollCheck(
    skill: Skill,
    ability: CheckAbility,
    dc: Int,
    dice: DicePort,
    catalog: SqliteCatalogAdapter,
): CharacterCheckResult {
    require(dc in 5..30)
    val profile = skills()
    val faces = mutableListOf<Int>()
    val observed = DicePort { die -> dice.roll(die).also { faces.add(it) } }
    val engine = CombatEngine(catalog, ReviewedBlueprints { error("A character skill check cannot request a world blueprint") }, observed)
    val modifiers = profile.modifiers(skill, ability).mapIndexed { index, modifier -> ModifierId("sheet-check:$index") to modifier }.toMap()
    val actor = Combatant(actorState(maximumHp), armorClass, Point3(0.0, 0.0, 0.0), 0.0, modifiers = modifiers)
    val state = CombatState(mapOf(hero to actor))
    val effect = Effect.AbilityCheck(profile.bonus(skill, ability), DifficultyClass(dc))
    val checked = engine.apply(state, Trigger(hero, hero, TurnId("sheet-check:${hero.raw}")), effect)
    val result = requireNotNull(checked.test)
    return CharacterCheckResult(requireNotNull(result.natural), requireNotNull(result.total), result.success, faces.toList())
}
