package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.Cover
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Counter
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.FireDefense
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.TurnOrder
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.nio.file.Files
import java.nio.file.Path

/** Offline referee replay. All targets are ordinary creatures, with no outstanding choices. */
internal fun replayBreath(args: Array<String>) {
    require(args.size == 3) { "--breath catalog-file fire-transcript.json" }
    val path = Path.of(args[2])
    require(Files.size(path) <= 65536)
    val input = ObjectMapper().readTree(Files.readString(path))
    SqliteCatalogAdapter(Path.of(args[1]), expectedCatalogHash()).use { catalog ->
        FireTranscript(input).run(catalog)
    }
}

private class FireTranscript(private val input: JsonNode) {
    private val owner = ActorId(input.string("actor"))
    private val rows = input.required("targets").also { require(it.isArray && it.size() in 1..64) }
    private val transcript = input.required("rolls").also { require(it.isArray) }.iterator()
    private val dice = DicePort { transcript.next().also { require(it.isInt) }.intValue() }

    fun run(catalog: SqliteCatalogAdapter) {
        val state = initial(catalog)
        val order = TurnOrder(listOf(InitiativeRoll(owner, input.number("face"), input.number("initiative"))))
        val rules = CombatEngine(catalog, ReviewedBlueprints { null }, dice).fireBreath
        val defenses = rows.map { FireDefense(ActorId(it.string("id")), Cover.valueOf(it.string("cover")), it.number("dexSave")) }
        var run = rules.begin(order.startTurn(state, 0.0), order, TurnId(input.string("turn")), input.point(), defenses)
        println("Shared fire damage: " + run.sharedDamage)
        while (!run.completed) {
            val id = run.remaining.first().actor
            val rolled = rules.save(run)
            run = rules.resolve(rolled, spendResistance = false)
            val hp = run.state.fighters.getValue(id).actor.hp.value
            val saved = requireNotNull(rolled.state.test).success
            println(id.raw + " saved=" + saved + " damage=" + requireNotNull(run.state.impact).taken + " hp=" + hp)
        }
        require(!transcript.hasNext()) { "Unused rolls" }
    }

    private fun initial(catalog: SqliteCatalogAdapter): CombatState {
        val record = requireNotNull(catalog.findRecord(BlueprintId(input.string("monster"))))
        require(record.admission == CatalogAdmission.ACCEPTED)
        val facts = requireNotNull(record.facts.monster)
        val monster = ActorStateCodec.restore(owner, facts.hitPoints, facts.hitPoints)
        val units = rows.associate { row ->
            val id = ActorId(row.string("id"))
            val hp = HitPoints(row.number("hp"))
            require(hp.value > 0)
            id to CombatantFactory.assemble(ActorStateCodec.restore(id, hp, hp), ArmorClass(row.number("ac")), row.point(), 0.0)
        }
        require(owner !in units && units.size == rows.size())
        val actor = CombatantFactory.assemble(
            monster,
            facts.armorClass,
            Point3(0.0, 0.0, 0.0),
            0.0,
            resources = mapOf(Resource(Pool.ACTION) to Counter(1, 1)),
            creature = CreatureState(facts),
        )
        return CombatState(units + (owner to actor))
    }

    private fun JsonNode.string(name: String) = requireNotNull(required(name).textValue())
    private fun JsonNode.number(name: String) = required(name).also { require(it.isInt) }.intValue()
    private fun JsonNode.point() = Point3(number("x").toDouble(), number("y").toDouble(), number("z").toDouble())
}
