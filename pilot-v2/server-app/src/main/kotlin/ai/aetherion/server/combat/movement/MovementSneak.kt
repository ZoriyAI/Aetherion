package ai.aetherion.server

import ai.aetherion.rules.PassageProgress

internal fun PassageProgress.sneakDecision(): PendingSneak? = pendingSneak?.let {
    PendingSneak(it.trigger, it.sneak, opportunity = true)
}

internal fun CampaignBattleFrame.movementHit(progress: PassageProgress, accepted: Boolean): CampaignBattleFrame = copy(
    hit = if (accepted) progress.pendingSneak != null || progress.state.impact != null else null,
    damage = if (accepted && progress.pendingSneak == null) progress.state.impact?.taken ?: 0 else null,
)
