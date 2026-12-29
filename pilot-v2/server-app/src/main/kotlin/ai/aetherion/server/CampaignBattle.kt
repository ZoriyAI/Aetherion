package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.ReviewedBlueprints

/** Bounded scene adapter to the shared rules engine; never an alternate combat engine. */
internal class CampaignBattle(private val catalog: SqliteCatalogAdapter, private val dice: DicePort) {
    val weapons by lazy { CampaignWeapons(catalog) }
    val armorTable = HeroArmorTable.load(catalog)
    private val cure by lazy { CampaignBattleCure(catalog) }
    val group by lazy { PartyBattle(this, catalog, profile) }
    internal val profile by lazy { CampaignBattleProfile(catalog, weapons, cure) }

    val casting get() = profile.casting
    val residentMaximum get() = profile.maximumHp

    fun replayCheck(sheet: CharacterSheet, actor: ActorRuntimeState, plan: CampaignCheck, dice: List<Int>): CharacterCheckResult =
        replayFaces(dice.map { ThrownFace(20, it) }) { source ->
            sheet.rollCheck(plan.skill, plan.ability, plan.dc, source, catalog, actor)
        }

    fun weaponLabel(id: String): String {
        require(id in weapons.forSale())
        return catalog.displayName(BlueprintId(id), "RU")
    }

    fun canPrepareCure(basis: ClassBasis): Boolean = cure.canPrepare(basis)

    fun canPrepareCure(sheet: CharacterSheet): Boolean = canPrepareCure(sheet.basis)

    fun start(
        sheet: CharacterSheet,
        actor: ActorRuntimeState,
        speed: Int,
        resident: CampaignResident? = null,
        opponent: ResidentKey = ResidentKey.OPENING,
    ): BattleOutcome {
        require(actor.currentHp > 0 && speed >= 0)
        val faces = mutableListOf<ThrownFace>()
        require(resident == null || resident.maxHp == profile.maximumHp && resident.instanceId == opponent.instance)
        val recordedSpeed = sheet.openingSpeed(speed)
        val initial = profile.initial(sheet, actor, recordedSpeed, recording(faces), resident?.hp)
        return outcome(sheet, BattleJournal(actor, recordedSpeed, faces.toList(), emptyList(), resident?.hp, opponent), initial, faces)
    }

    fun resume(sheet: CharacterSheet, journal: BattleJournal): BattleOutcome =
        outcome(sheet, journal, replay(sheet, journal), journal.decisions.lastOrNull()?.rolls ?: journal.initiative)

    fun act(
        sheet: CharacterSheet,
        journal: BattleJournal,
        order: BattleOrder,
        terms: InfluenceTerms? = null,
        hands: HandsChoice? = null,
    ): BattleOutcome {
        val before = replay(sheet, journal)
        val faces = mutableListOf<ThrownFace>()
        val step = BattleDecision(order, emptyList(), terms, hands = hands)
        val active = before.copy(offerSneak = true, rebukeResult = null)
        val after = play(sheet, journal, active, step, recording(faces), journal.decisions.lastOrNull()).copy(offerSneak = false)
        val recorded = step.copy(rolls = faces.toList(), sneakOffer = after.pendingSneak?.let { true })
        val appended = journal.copy(decisions = journal.decisions + recorded)
        return outcome(sheet, appended, after, faces)
    }

    private fun replay(sheet: CharacterSheet, journal: BattleJournal): CampaignBattleFrame {
        sheet.requireRecordedSpeed(journal.speed)
        var frame = replayFaces(journal.initiative) { profile.initial(sheet, journal.initial, journal.speed, it, journal.residentHp) }
        var previous: BattleDecision? = null
        journal.decisions.forEach { decision ->
            val active = frame.copy(offerSneak = decision.sneakOffer == true, rebukeResult = null)
            frame = replayFaces(decision.rolls) { play(sheet, journal, active, decision, it, previous) }
                .replayedOffer(decision.sneakOffer)
            previous = decision
        }
        return frame
    }

    private fun play(
        sheet: CharacterSheet,
        journal: BattleJournal,
        before: CampaignBattleFrame,
        step: BattleDecision,
        dice: DicePort,
        previous: BattleDecision?,
    ): CampaignBattleFrame {
        val view = CampaignBattleView(sheet, profile, journal.speed)
        requireHandsDecision(step.order.name, step.hands, step.influence, step.sneakOffer, step.rolls)
        before.requireDamageResponse(step.order.name, step.influence, step.hands)
        if (step.hands != null) {
            require(!view.ended(before))
            val combat = CombatEngine(catalog, ReviewedBlueprints { null }, dice)
            return before.duelHands(sheet, profile, journal.opponent, step.hands, combat)
        }
        if (step.influence != null) {
            require(!view.ended(before))
            val combat = CombatEngine(catalog, ReviewedBlueprints { null }, dice)
            val ready = before.beforeStrikeDecision(step.order.name)
            return ready.duelInfluence(sheet, profile, journal.opponent, step, previous, combat, dice)
        }
        require(step.order.name in view.legal(before))
        val after = reducer(sheet, journal.speed, dice).apply(before, step.order)
        val state = after.state.copy(lines = profile.duelPaths(sheet))
        return after.copy(state = state, passage = after.passage?.withState(state))
    }

    private fun reducer(sheet: CharacterSheet, speed: Int, source: DicePort) =
        CampaignBattleReducer(sheet, profile, speed, CombatEngine(catalog, ReviewedBlueprints { null }, source), source)

    private fun outcome(sheet: CharacterSheet, journal: BattleJournal, frame: CampaignBattleFrame, faces: List<ThrownFace>): BattleOutcome {
        val projection = CampaignBattleView(sheet, profile, journal.speed)
        return BattleOutcome(
            journal,
            journal.initial.update(frame.state.fighters.getValue(sheet.hero)),
            CampaignResident(journal.opponent.instance, frame.state.fighters.getValue(profile.npc).actor.hp.value, profile.maximumHp),
            frame.next.raw,
            frame.reacting,
            projection.ended(frame),
            projection.view(frame, faces),
            frame,
        )
    }

    fun recording(faces: MutableList<ThrownFace>) = DicePort { die ->
        dice.roll(die).also {
            require(it in 1..die.value)
            faces.add(ThrownFace(die.value, it))
        }
    }
}

internal fun <T> replayFaces(faces: List<ThrownFace>, action: (DicePort) -> T): T {
    val iterator = faces.iterator()
    val source = DicePort { die ->
        require(iterator.hasNext())
        val face = iterator.next()
        require(face.sides == die.value && face.result in 1..die.value)
        face.result
    }
    return action(source).also { require(!iterator.hasNext()) }
}
