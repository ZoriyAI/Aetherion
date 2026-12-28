package ai.aetherion.server

import ai.aetherion.domain.ActorId

internal fun partyReactionLegal(
    frame: CampaignBattleFrame,
    sheets: Map<ActorId, CharacterSheet>,
    profile: CampaignBattleProfile,
    motion: PartyBattleMovement,
): List<String> = buildList {
    add("ACCEPT")
    sheets[frame.next]?.let { addAll(profile.martialReactions(it).map { order -> order.name }) }
    sheets[frame.next]?.takeIf(profile::armed)?.let { sheet ->
        add("ACCEPT_WEAPON")
        val masteries = motion.reactionMasteries(frame)
        masteries.forEach { add("ACCEPT_" + it.name) }
        if (profile.versatile(sheet)) {
            add("ACCEPT_WEAPON_2H")
            masteries.forEach { add("ACCEPT_" + it.name + "_2H") }
        }
    }
    add("DECLINE")
}
