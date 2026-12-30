package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDiagnostics
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogIdentity
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.Cover
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.LegacyCatalogKey
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId

internal object TimedMasteryFixture {
    val first = ActorId("first")
    val second = ActorId("second")
    val target = ActorId("target")
    val clear = SightLine(Cover.NONE, false)

    fun state(): CombatState = CombatState(
        listOf(first, second, target).mapIndexed { index, id ->
            id to Combatant(
                ActorStateCodec.restore(id, HitPoints(20), HitPoints(20)),
                ArmorClass(10),
                Point3(index * 5.0, 0.0, 0.0),
                30.0,
                resources = mapOf(Resource(Pool.REACTION) to Counter(1, 1)),
            )
        }.toMap(),
        metric = DistanceMetric.TACTICAL_GRID_5FT,
    )

    fun start(state: CombatState, actor: ActorId): CombatState = TurnOrder(listOf(InitiativeRoll(actor, 10, 10))).startTurn(state, 30.0)

    fun attack(state: CombatState, source: ActorId, target: ActorId, vararg faces: Int): CombatState {
        val rolls = faces.iterator()
        val checks = CombatChecks(CombatRolls(DicePort { rolls.next() }))
        return checks.resolve(state, trigger(source, target), Effect.AttackRoll(0, clear))
    }

    fun engine(vararg faces: Int): CombatEngine {
        val rolls = faces.iterator()
        return CombatEngine(UnusedMasteryCatalog, ReviewedBlueprints { null }, DicePort { rolls.next() })
    }

    fun trigger(source: ActorId, target: ActorId) = Trigger(source, target, TurnId("mastery-turn"))
}

private object UnusedMasteryCatalog : CatalogRepository {
    override val identity: CatalogIdentity get() = error("Catalog not used by timed mastery")
    override fun findRecord(id: BlueprintId): CatalogRecord? = error("Catalog not used by timed mastery")
    override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> = error("Catalog not used by timed mastery")
    override fun resolveAlias(key: LegacyCatalogKey): AliasResolution = error("Catalog not used by timed mastery")
    override fun diagnostics(): CatalogDiagnostics = error("Catalog not used by timed mastery")
}
