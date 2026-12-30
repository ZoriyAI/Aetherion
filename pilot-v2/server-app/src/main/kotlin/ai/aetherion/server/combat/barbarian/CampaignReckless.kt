package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Effect
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.canDeclareReckless
import ai.aetherion.rules.isReckless

internal const val RECKLESS_PREFIX = "RECKLESS_"

internal fun CampaignBattleFrame.canOfferReckless(sheet: CharacterSheet?): Boolean = sheet?.basis == ClassBasis.BARBARIAN &&
    sheet.level.value >= 2 &&
    order.current == sheet.hero &&
    state.canDeclareReckless(sheet.hero)

internal fun CampaignBattleFrame.recklessView(seat: String, ended: Boolean): Map<String, Boolean> =
    if (!ended && state.isReckless(ActorId(seat))) mapOf("reckless" to true) else emptyMap()

internal fun MeleeOption.meleeRoll(reckless: Boolean, enemy: Boolean = true) = Effect.AttackRoll(
    attackBonus,
    sight,
    rageEnemy = enemy,
    attackAbility = attackAbility,
    reckless = reckless,
    weaponOrUnarmed = true,
)
