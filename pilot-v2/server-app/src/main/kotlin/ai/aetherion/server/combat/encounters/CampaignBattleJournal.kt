package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.PassageProgress
import ai.aetherion.rules.TestResult
import ai.aetherion.rules.TurnOrder

/**
 * Existing journal enum remains stable; Font choices carry only their selected regular slot circle.
 * [key] is the shared party/duel wire key, while replay continues storing the enum name.
 */
internal enum class BattleOrder(val fontCircle: Int? = null) {
    STRIKE,
    RECKLESS_STRIKE,
    RECKLESS_WEAPON,
    RECKLESS_WEAPON_2H,
    ART_STR_DIE,
    ART_DEX_FIXED,
    ART_DEX_DIE,
    ART_WEAPON_STR,
    ART_WEAPON_STR_DIE,
    ART_WEAPON_DEX,
    ART_WEAPON_DEX_DIE,
    ART_WEAPON_STR_2H,
    ART_WEAPON_STR_DIE_2H,
    ART_WEAPON_DEX_2H,
    ART_WEAPON_DEX_DIE_2H,
    ACCEPT_ART_STR_DIE,
    ACCEPT_ART_DEX_FIXED,
    ACCEPT_ART_DEX_DIE,
    ACCEPT_ART_WEAPON_STR,
    ACCEPT_ART_WEAPON_STR_DIE,
    ACCEPT_ART_WEAPON_DEX,
    ACCEPT_ART_WEAPON_DEX_DIE,
    ACCEPT_ART_WEAPON_STR_2H,
    ACCEPT_ART_WEAPON_STR_DIE_2H,
    ACCEPT_ART_WEAPON_DEX_2H,
    ACCEPT_ART_WEAPON_DEX_DIE_2H,
    BONUS_STR_FIXED,
    BONUS_STR_DIE,
    BONUS_DEX_FIXED,
    BONUS_DEX_DIE,
    FLURRY_STR_FIXED,
    FLURRY_STR_DIE,
    FLURRY_DEX_FIXED,
    FLURRY_DEX_DIE,
    FOLLOW_STR_FIXED,
    FOLLOW_STR_DIE,
    FOLLOW_DEX_FIXED,
    FOLLOW_DEX_DIE,
    CURE_SELF,
    FONT_FIRST(1),
    FONT_SECOND(2),
    FONT_THIRD(3),
    FONT_FOURTH(4),
    FONT_FIFTH(5),
    FONT_SIXTH(6),
    FONT_SEVENTH(7),
    FONT_EIGHTH(8),
    FONT_NINTH(9),
    RAGE,
    EXTEND_RAGE,
    SECOND_WIND,
    ACTION_SURGE,
    LAY_ON_HANDS,
    SNEAK_ATTACK,
    SKIP_SNEAK,
    WEAPON,
    ACCEPT_WEAPON,
    WEAPON_2H,
    ACCEPT_WEAPON_2H,
    APPROACH,
    RETREAT,
    DISENGAGE,
    DASH,
    DODGE,
    CUNNING_DASH,
    CUNNING_DISENGAGE,
    PATIENT_DEFENSE,
    PATIENT_DEFENSE_FOCUS,
    STEP_OF_WIND,
    STEP_OF_WIND_FOCUS,
    END_TURN,
    HELLISH_REBUKE,
    DECLINE_REBUKE,
    ACCEPT,
    DECLINE,
    DEATH_SAVE,
    CONCENTRATION_SAVE,
    STAND,
    TRUCE,
    INFLUENCE,
    INFLUENCE_MIND,
    ;

    val key get() = fontCircle?.let { "FONT_OF_INSPIRATION:$it" } ?: name

    companion object {
        /** Accepts only canonical public keys; internal Font enum names are not extra command aliases. */
        fun fromKey(key: String): BattleOrder = requireNotNull(entries.singleOrNull { it.key == key })
    }
}

/** Private replay material. The caller persists this atomically; only outcome.view is public. */
@JvmRecord
internal data class BattleJournal(
    val initial: ActorRuntimeState,
    val speed: Int,
    val initiative: List<ThrownFace>,
    val decisions: List<BattleDecision>,
    val residentHp: Int? = null,
    val opponent: ResidentKey = ResidentKey.OPENING,
) {
    init {
        require(speed >= 0 && initial.currentHp > 0)
        require(initiative.isNotEmpty())
    }
}

@JvmRecord
internal data class BattleDecision(
    val order: BattleOrder,
    val rolls: List<ThrownFace>,
    val influence: InfluenceTerms? = null,
    val sneakOffer: Boolean? = null,
    val hands: HandsChoice? = null,
)

internal data class BattleOutcome(
    val journal: BattleJournal,
    val actor: ActorRuntimeState,
    val resident: CampaignResident,
    val next: String,
    val reaction: Boolean,
    val ended: Boolean,
    val view: Map<String, Any?>,
    val frame: CampaignBattleFrame,
)

/** A recorded order must consume only the dice admitted when it was committed. */
internal enum class BattleResolutionRules(val allowsPotentCantrip: Boolean) {
    PREVIOUS(false),
    CURRENT(true),
}

internal data class CampaignBattleFrame(
    val state: CombatState,
    val order: TurnOrder,
    val passage: PassageProgress? = null,
    val disengaged: Set<ActorId> = emptySet(),
    val deathSaveDue: Boolean = false,
    val truce: Boolean = false,
    val willing: Set<ActorId> = emptySet(),
    val hit: Boolean? = null,
    val damage: Int? = null,
    val healed: Int? = null,
    val spellSave: TestResult? = null,
    val flurryOwner: ActorId? = null,
    val offerSneak: Boolean = false,
    val pendingSneak: PendingSneak? = null,
    val missileSaves: List<MissileSave> = emptyList(),
    val missileHits: List<MissileHit> = emptyList(),
    val bardicDice: Map<String, StoredBardicDie> = emptyMap(),
    val bardicStartSeconds: Long = 0,
    val pendingBardic: PendingBattleBardic? = null,
    val rebuke: RebukeOffer? = null,
    val rebukeResult: RebukeResult? = null,
    val pendingBeams: PendingSpellBeams? = null,
    val resolutionRules: BattleResolutionRules = BattleResolutionRules.CURRENT,
    val potentCantrip: Boolean = false,
) {
    val reacting get() = rebuke != null || state.window != null
    val next
        get() = rebuke?.caster ?: pendingBardic?.test?.trigger?.source ?: pendingSneak?.trigger?.source
            ?: state.window?.trigger?.target ?: state.awaitingConcentration?.target ?: order.current
}
