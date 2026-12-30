package ai.aetherion.rules

import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.RollRuling

/** The standard thresholds take precedence over a proposed situational DC. */
object RollDifficulty {
    fun resolve(kind: RollKind, proposed: DifficultyClass? = null): RollRuling = when (kind) {
        RollKind.DEATH_SAVE, RollKind.MALNUTRITION_SAVE -> RollRuling(kind, DifficultyClass(10), true)
        RollKind.ATTACK, RollKind.ABILITY_CHECK, RollKind.SAVING_THROW, RollKind.CONCENTRATION -> RollRuling(kind, proposed, false)
    }
}
