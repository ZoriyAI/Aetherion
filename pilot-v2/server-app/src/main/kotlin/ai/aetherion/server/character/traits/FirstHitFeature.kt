package ai.aetherion.server

import ai.aetherion.rules.FirstHitRider

/** Restore earned components from validated progression. Names, appearance and client commands grant no combat benefits. */
internal val CharacterSheet.firstHitRider: FirstHitRider?
    get() = FirstHitRider.RAGE_DICE.takeIf {
        basis == ClassBasis.BARBARIAN && level.value >= 3 && subclass == HeroSubclass.BERSERKER
    }

/** Both battle presentations share the paid dice count without exposing the private ability or inferring rolls. */
internal fun CampaignBattleFrame.firstHitView(): Map<String, Int> = if (frenzyDice > 0) mapOf("frenzyDice" to frenzyDice) else emptyMap()
