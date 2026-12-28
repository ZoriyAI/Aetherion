package ai.aetherion.server

/** Last completed encounter replays with the hands that rolled it, even after the weapon changes owners. */
internal fun CampaignSessionV2.replayContext(): CampaignSessionV2 {
    if (replayGear == null && growth?.prior.isNullOrEmpty() && growth?.priorSkills == null) return this
    val earlier = growth?.let {
        it.copy(gains = (it.gains + it.priorSkills.orEmpty()) - it.prior, prior = emptySet(), priorSkills = null)
    }
    return copy(equipped = replayGear ?: equipped, growth = earlier)
}

internal fun CampaignSessionV2.changeGear(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    val changed = handleGear(cmd, engine)
    if (replayGear != null || battle == null && party == null || changed.equipped == equipped) return changed
    return changed.copy(replayGear = equipped)
}

internal fun CampaignSessionV2.validateReplayGear(engine: CampaignBattle) {
    val prior = replayGear ?: return
    require(battle != null || party != null)
    require(prior.values.distinctBy { it.instanceId }.size == prior.size)
    val stock = (equipped.values + pack?.stowed.orEmpty()).associateBy { it.instanceId }
    prior.forEach { (seat, weapon) ->
        require(weapon.owner == seat && seat in actors && stock[weapon.instanceId]?.id == weapon.id)
        engine.weapons.resolve(sheet(engine.armorTable, seat), weapon.id, weapon.ability)
    }
}
