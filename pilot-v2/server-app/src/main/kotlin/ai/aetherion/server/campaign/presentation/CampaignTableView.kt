package ai.aetherion.server

import ai.aetherion.rules.HeroArmorTable

/** Keep the saved first observation alongside the latest public change, only while playing at that place. */
private fun CampaignSessionV2.tableView(table: HeroArmorTable): Map<String, Any?> {
    val view = withPublicHistory().base.publicView(table, growth?.gains?.get(base.active))
    if (base.phase != CampaignPhase.PLAY && base.phase != CampaignPhase.DRAFT) return view
    val world = base.story.world
    val people = view + ("people" to residents.publicPeople(world, here()))
    val latest = placeHistory?.publicChange(here()) ?: return people
    val current = people + ("world" to world.copy(opening = latest.account + " " + latest.opportunity))
    return if (base.phase == CampaignPhase.PLAY) current + ("firstVisitOpening" to world.opening) else current
}

internal fun CampaignSessionV2.publicView(engine: CampaignBattle, page: PersonalPageRequest? = null): Map<String, Any?> {
    if (base.phase == CampaignPhase.PLAY && finale != null) return finaleView(finale)
    val view = tableView(engine.armorTable)
    if (base.phase != CampaignPhase.PLAY) return view
    val action = actionTerm?.let { mapOf("actionTerm" to it) }.orEmpty()
    val playing = view + action + playView(engine, page)
    return playing + sharedAddress(playing)
}

private fun CampaignSessionV2.playView(engine: CampaignBattle, page: PersonalPageRequest?): Map<String, Any?> {
    val runtime = actors[base.active]
    val hero = base.story.group.heroes.single { it.seat == base.active }

    val extra = rally?.let { call ->
        val names = call.challenge.opponents.map { residents.person(it, base.story.world) }
        mapOf("rally" to mapOf("starter" to call.challenge.heroes.first().initial.hero, "opponents" to names))
    }.orEmpty()
    val fight = battleView(engine)
    val receipt = services?.receipt(base.active, minute).orEmpty()
    val history = PersonalServiceLog(this).view(page) +
        PersonalFactLog(this).view(page?.forLog(PersonalLog.FACT)) +
        PublicChronicleLog(this).view(page?.forLog(PersonalLog.CHRONICLE))
    val free = freeForDecision(engine)
    val hidden = privateStoryPositions()
    val closing = if (free && base.story.history.indices.any { it !in hidden }) mapOf("canFinish" to true) else emptyMap()
    val abilities = featureNameView(hero) + windView(engine, free) + growthView(engine, free) + parleyMindView(engine)
    val hands = recoveryView(free) + handsView(engine, free) + partyBardicView(engine, free) + rageView(engine, free)
    return hands + abilities + closing + extra + receipt + history + workReceipt() + parleyView() + moneyView(hero.basis) + mapOf(
        "pack" to packView(engine, fight?.get("ended") == false),
        "training" to trainingView(engine.weapons, hero.basis),
        "runtime" to runtime?.withClassCounters(sheet(engine.armorTable))?.view(),
        "spellOptions" to if (runtime == null) engine.casting.options(hero.basis).map { it.id } else emptyList(),
        "selectedSpells" to spells[base.active].orEmpty(),
        "canPrepareCure" to (runtime == null && engine.canPrepareCure(hero.basis)),
        "preparedCureWounds" to (base.active in prepared),
        "weaponOptions" to engine.weapons.options().filter { runtime == null || it["id"] == equipped[base.active]?.id },
        "equippedWeapon" to equipped[base.active]?.view(),
        "activity" to activity?.let { activityView(it) },
        "rest" to restView(engine),
        "battle" to fight.takeUnless { awaitingParley() },
        "minute" to minute,
    )
}

private fun CampaignSessionV2.partyBardicView(engine: CampaignBattle, free: Boolean): Map<String, Any?> {
    val shared = groupEncounter(engine)
    return if (shared != null && shared.outcome == null) shared.bardicBattleView(this, engine) else bardicView(engine, free)
}

private fun CampaignSessionV2.restView(engine: CampaignBattle) = rest?.let {
    if (it.long != null) return@let longRestView(engine, it.long)
    mapOf("canSpend" to actor().availableHitDice.isNotEmpty(), "face" to it.face, "healed" to it.healed) +
        arcaneRestView(sheet(engine.armorTable), actor())
}

private fun CampaignSessionV2.awaitingParley() = parleys?.pending != null || parleyMind != null

private fun CampaignSessionV2.battleView(engine: CampaignBattle): Map<String, Any?>? {
    if (rally != null) return null
    val shared = groupEncounter(engine)
    if (shared != null) return shared.takeIf { base.active in it.actors }?.view(this)
    val duel = encounter(engine)?.takeIf { it.actor.hero == base.active } ?: return null
    val person = residents.person(duel.journal.opponent, base.story.world)
    return duel.view + ("person" to person) + duel.frame.sneakView { person }
}

private fun CampaignSessionV2.activityView(kind: ActivityKind): Map<String, Any?> {
    if (kind == ActivityKind.WALK) return walkView()
    if (kind == ActivityKind.AID) return aidView()
    if (kind == ActivityKind.WORK) return requireNotNull(commissions?.pending).view(this)
    if (kind == ActivityKind.HIRE) return requireNotNull(services).quote().view(this)
    if (kind == ActivityKind.BUY) return requireNotNull(market?.quote).view(this)
    val name = residents.pending?.let { residents.person(it, base.story.world) }
    val group = if (kind == ActivityKind.DUEL) PartyInvitation(this).fields() else emptyMap()
    return mapOf("kind" to kind, "person" to name) + group
}
