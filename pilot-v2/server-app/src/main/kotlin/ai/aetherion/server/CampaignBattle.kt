package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.TurnOrder

/** Bounded scene adapter to the shared rules engine; never an alternate combat engine. */
internal class CampaignBattle(private val catalog: SqliteCatalogAdapter, private val dice: DicePort) {
    val weapons by lazy { CampaignWeapons(catalog) }
    val armorTable = HeroArmorTable.load(catalog)
    private val cure by lazy { CampaignBattleCure(catalog) }
    val group by lazy { PartyBattle(this, catalog, profile) }
    private val profile by lazy { CampaignBattleProfile(catalog, weapons, cure) }

    val casting get() = profile.casting
    val residentMaximum get() = profile.maximumHp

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
        val initial = initial(sheet, actor, speed, recording(faces), resident?.hp)
        return outcome(sheet, BattleJournal(actor, speed, faces.toList(), emptyList(), resident?.hp, opponent), initial, faces)
    }

    fun resume(sheet: CharacterSheet, journal: BattleJournal): BattleOutcome =
        outcome(sheet, journal, replay(sheet, journal), journal.decisions.lastOrNull()?.rolls ?: journal.initiative)

    fun act(sheet: CharacterSheet, journal: BattleJournal, order: BattleOrder): BattleOutcome {
        val before = replay(sheet, journal)
        require(order.name in CampaignBattleView(sheet, profile, journal.speed).legal(before))
        val faces = mutableListOf<ThrownFace>()
        val after = reducer(sheet, journal.speed, recording(faces)).apply(before, order)
        val appended = journal.copy(decisions = journal.decisions + BattleDecision(order, faces.toList()))
        return outcome(sheet, appended, after, faces)
    }

    private fun replay(sheet: CharacterSheet, journal: BattleJournal): CampaignBattleFrame {
        var frame = replayFaces(journal.initiative) { initial(sheet, journal.initial, journal.speed, it, journal.residentHp) }
        journal.decisions.forEach { decision ->
            require(decision.order.name in CampaignBattleView(sheet, profile, journal.speed).legal(frame))
            frame = replayFaces(decision.rolls) { reducer(sheet, journal.speed, it).apply(frame, decision.order) }
        }
        return frame
    }

    private fun initial(sheet: CharacterSheet, actor: ActorRuntimeState, speed: Int, source: DicePort, hp: Int?): CampaignBattleFrame {
        val hero = actor.toCombatant(sheet)
        require(hero.actor.id != profile.npc)
        val npc = profile.unit(hero.point, hp)
        val state = CombatState(mapOf(hero.actor.id to hero, npc.actor.id to npc), metric = DistanceMetric.TACTICAL_GRID_5FT)
        val entries = listOf(hero.actor.id, profile.npc).map { InitiativeEntry(it, profile.dexterity(sheet, it)) }
        val initiative = TurnOrder.roll(entries, CampaignBattleArmor.apply(state, sheet), source)
        val startingSpeed = if (initiative.current == sheet.hero) CampaignBattleArmor.speed(sheet, speed) else profile.npcSpeed
        return CampaignBattleFrame(initiative.startTurn(state, startingSpeed.toDouble(), source), initiative)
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
            frame.state.window != null,
            projection.ended(frame),
            projection.view(frame, faces),
        )
    }

    fun recording(faces: MutableList<ThrownFace>) = DicePort { die ->
        dice.roll(die).also {
            require(it in 1..die.value)
            faces.add(ThrownFace(die.value, it))
        }
    }

    fun <T> replayFaces(faces: List<ThrownFace>, action: (DicePort) -> T): T {
        val iterator = faces.iterator()
        val source = DicePort { die ->
            require(iterator.hasNext())
            val face = iterator.next()
            require(face.sides == die.value && face.result in 1..die.value)
            face.result
        }
        return action(source).also { require(!iterator.hasNext()) }
    }
}
