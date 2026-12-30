package ai.aetherion.server

/** Only the current owner sees their inventory; a recipient sees the single offered item. */
internal fun CampaignSessionV2.packView(engine: CampaignBattle, inEncounter: Boolean = false): Map<String, Any?>? {
    if (base.phase != CampaignPhase.PLAY || base.active !in actors) return null
    val offer = pack?.offer
    if (offer != null && offer.to != base.active) return null
    if (inEncounter || awaitingOtherDecision()) return null
    val facts = engine.weapons.options().associateBy { it["id"] }
    val items = (equipped.values + pack?.stowed.orEmpty()).filter { it.owner == base.active }.map { item ->
        item.view() + mapOf("finesse" to requireNotNull(facts[item.id])["finesse"], "held" to (equipped[base.active] == item))
    }
    val heroes = base.story.group.heroes
    val recipients = heroes.filter { it.seat != base.active && actors[it.seat]?.canHandleGear() == true }
        .map { mapOf("seat" to it.seat, "name" to it.character) }
    val incoming = offer?.let { pending ->
        val item = requireNotNull((equipped.values + pack?.stowed.orEmpty()).singleOrNull { it.instanceId == pending.instanceId })
        mapOf(
            "from" to pending.from,
            "name" to heroes.single { it.seat == pending.from }.character,
            "instanceId" to item.instanceId,
            "id" to item.id,
        )
    }
    return mapOf("items" to items, "recipients" to recipients, "offer" to incoming)
}

private fun CampaignSessionV2.awaitingOtherDecision() =
    base.pending != null || base.plan != null || activity != null || rest != null || rally != null
