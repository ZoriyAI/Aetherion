package ai.aetherion.server

import ai.aetherion.rules.Condition

/** Ownership and grip may change; the first owner's identity remains the object's origin. */
@JvmRecord
internal data class CampaignPack(
    val stowed: List<HeldWeapon> = emptyList(),
    val origins: Map<String, String> = emptyMap(),
    val offer: CampaignPackOffer? = null,
)

@JvmRecord
internal data class CampaignPackOffer(val from: String, val to: String, val instanceId: String) {
    init {
        require(from.matches(Regex("p[1-4]")) && to.matches(Regex("p[1-4]")) && from != to)
        require(instanceId.matches(Regex("item:[0-9a-f]{32}")))
    }
}

internal fun CampaignSessionV2.validatePack(engine: CampaignBattle) {
    val contents = equipped.values + pack?.stowed.orEmpty()
    require(contents.map { it.instanceId }.distinct().size == contents.size)
    contents.forEach { item ->
        require(item.owner in actors && item.instanceId.removePrefix("item:") in base.receipts)
        engine.weapons.resolve(sheet(engine.armorTable, item.owner), item.id, item.ability)
    }
    pack?.origins.orEmpty().forEach { (instance, origin) ->
        require(contents.any { it.instanceId == instance } && origin in actors)
    }
    pack?.offer?.let { validatePackOffer(it, contents) }
}

private fun CampaignSessionV2.validatePackOffer(offer: CampaignPackOffer, contents: List<HeldWeapon>) {
    require(contents.singleOrNull { it.instanceId == offer.instanceId }?.owner == offer.from)
    require(offer.to in actors && base.active == offer.to)
    require(actors.getValue(offer.from).canHandleGear() && actors.getValue(offer.to).canHandleGear())
    require(base.phase == CampaignPhase.PLAY || base.phase == CampaignPhase.HANDOFF)
    require(base.pending == null && base.plan == null && activity == null && rest == null && rally == null)
}

internal fun CampaignSessionV2.handleGear(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    require(cmd.verb == CampaignVerb.GEAR && cmd.seat == base.active && base.phase == CampaignPhase.PLAY)
    requireGearWindow(engine)
    return if (pack?.offer != null) {
        answerPackOffer(cmd)
    } else {
        when (cmd.text("action")) {
            "STOW" -> stowWeapon(cmd)
            "EQUIP" -> equipWeapon(cmd, engine)
            "OFFER" -> offerWeapon(cmd)
            else -> throw IllegalArgumentException("Unknown gear action")
        }
    }
}

private fun CampaignSessionV2.requireGearWindow(engine: CampaignBattle) {
    require(base.pending == null && base.plan == null && activity == null && rest == null && rally == null)
    require(encounter(engine)?.ended != false)
    require(groupEncounter(engine)?.let { it.outcome == null } != true)
    require(base.active in actors && actor().canHandleGear())
}

private fun CampaignSessionV2.ownedWeapon(instanceId: String): HeldWeapon =
    requireNotNull((equipped.values + pack?.stowed.orEmpty()).singleOrNull { it.instanceId == instanceId && it.owner == base.active })

private fun CampaignSessionV2.stowWeapon(cmd: CampaignCommand): CampaignSessionV2 {
    cmd.fields("action", "instanceId")
    val item = ownedWeapon(cmd.text("instanceId"))
    require(equipped[base.active] == item)
    val contents = pack ?: CampaignPack()
    return copy(equipped = equipped - base.active, pack = contents.copy(stowed = contents.stowed + item))
}

private fun CampaignSessionV2.equipWeapon(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    cmd.fields("action", "instanceId", "ability")
    val contents = requireNotNull(pack)
    val item = ownedWeapon(cmd.text("instanceId"))
    require(item in contents.stowed)
    val selected = item.copy(ability = cmd.text("ability"))
    engine.weapons.resolve(sheet(engine.armorTable), selected.id, selected.ability)
    val old = listOfNotNull(equipped[base.active])
    return copy(
        equipped = equipped + (base.active to selected),
        pack = contents.copy(stowed = contents.stowed.filter { it.instanceId != item.instanceId } + old),
    )
}

private fun CampaignSessionV2.offerWeapon(cmd: CampaignCommand): CampaignSessionV2 {
    cmd.fields("action", "instanceId", "to")
    val item = ownedWeapon(cmd.text("instanceId"))
    val recipient = cmd.text("to")
    require(recipient != base.active && recipient in actors && actors.getValue(recipient).canHandleGear())
    val contents = pack ?: CampaignPack()
    return copy(
        base = base.transferTo(recipient),
        pack = contents.copy(offer = CampaignPackOffer(item.owner, recipient, item.instanceId)),
    )
}

internal fun ActorRuntimeState.canHandleGear() = currentHp > 0 &&
    !death.dead &&
    conditions.none {
        it in setOf(Condition.INCAPACITATED, Condition.PARALYZED, Condition.PETRIFIED, Condition.STUNNED, Condition.UNCONSCIOUS)
    }

private fun CampaignSessionV2.answerPackOffer(cmd: CampaignCommand): CampaignSessionV2 {
    cmd.fields("action", "instanceId")
    val contents = requireNotNull(pack)
    val offer = requireNotNull(contents.offer)
    require(cmd.seat == offer.to && cmd.text("instanceId") == offer.instanceId)
    val item = requireNotNull((equipped.values + contents.stowed).singleOrNull { it.instanceId == offer.instanceId })
    require(item.owner == offer.from)
    val next = base.transferTo(offer.from)
    return when (cmd.text("action")) {
        "DECLINE" -> copy(base = next, pack = contents.copy(offer = null))
        "ACCEPT" -> copy(
            base = next,
            equipped = if (equipped[offer.from]?.instanceId == item.instanceId) equipped - offer.from else equipped,
            pack = contents.copy(
                stowed = contents.stowed.filter { it.instanceId != item.instanceId } + item.copy(owner = offer.to),
                origins = contents.origins + (item.instanceId to (contents.origins[item.instanceId] ?: offer.from)),
                offer = null,
            ),
        )
        else -> throw IllegalArgumentException("Gear offer requires recipient consent")
    }
}
