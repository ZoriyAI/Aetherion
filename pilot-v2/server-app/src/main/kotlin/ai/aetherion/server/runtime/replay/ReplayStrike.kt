package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.AttackUse
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.Cover
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WorldEntity
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.TableEngine
import ai.aetherion.rules.Trigger
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.nio.file.Files
import java.nio.file.Path

/** A local, deterministic QA transcript. No network input, saved game or privileged player projection. */
internal fun replayStrike(args: Array<String>) {
    require(args.size == 3) { "--replay catalog-file melee-transcript.json" }
    val path = Path.of(args[2])
    require(Files.size(path) <= 65536)
    val raw = ObjectMapper().readTree(Files.readString(path))
    SqliteCatalogAdapter(Path.of(args[1]), expectedCatalogHash()).use { catalog ->
        MeleeTranscript(raw, catalog).run()
    }
}

private class MeleeTranscript(private val raw: JsonNode, private val catalog: SqliteCatalogAdapter) {
    private val source = ActorId(text("source"))
    private val target = ActorId(text("target"))
    private val trigger = Trigger(source, target, TurnId("replay"))
    private val item = EntityId("held")
    private val weapon = weapon()
    private val engine = TableEngine()

    fun run() {
        require(source != target && AttackUse.valueOf(text("use")) == AttackUse.MELEE)
        val range = number("distanceFt")
        require(range in 0..weapon.normalRangeFt.value)
        val transcript = raw.required("rolls").also { require(it.isArray) }.iterator()
        val dice = DicePort { transcript.next().also { require(it.isInt) }.intValue() }
        val combat = CombatEngine(catalog, ReviewedBlueprints { null }, dice)
        val state = initial(range)
        val path = SightLine(Cover.valueOf(text("cover")), false)
        val attack = combat.apply(state, trigger, Effect.AttackRoll(number("attackBonus"), path))
        val strike = requireNotNull(engine.strike(state.campaign(), source, item, AttackUse.MELEE))
        val result = combat.apply(attack, trigger, Effect.DealDamage(strike, number("damageBonus"), DamageBasis.ATTACK))
        require(!transcript.hasNext()) { "Unused rolls" }
        println(attack.test)
        println(result.impact)
        println("Remaining HP: " + result.fighters.getValue(target).actor.hp.value)
    }

    private fun weapon(): WeaponComponent {
        val key = BlueprintId(text("weapon"))
        val record = requireNotNull(catalog.findRecord(key))
        require(record.admission == CatalogAdmission.ACCEPTED)
        val facts = requireNotNull(record.facts.equipment?.weapon)
        require(!facts.ranged)
        return facts.restore(
            key,
            WeaponComponent(
                WeaponId(key.raw.removePrefix("weapon:")),
                facts.diceCount,
                facts.diceSides,
                facts.damageType,
                facts.handsRequired,
                fixedDamage = facts.fixedDamage,
            ),
        )
    }

    private fun initial(range: Int): CombatState {
        val equipped = EquippableComponent(EquipSlot.MAIN_HAND, weapon.handsRequired, source)
        val hp = HitPoints(number("hitPoints"))
        val actors = listOf(ActorStateCodec.restore(source, hp, hp), ActorStateCodec.restore(target, hp, hp))
        val start = CampaignState(actors, listOf(WorldEntity(item, components = listOf(weapon, equipped))))
        val grip = GripMode.valueOf(text("grip"))
        val state = if (grip.hands == weapon.handsRequired) start else engine.changeGrip(start, source, item, grip).state
        require(state.entities.single().get<EquippableComponent>()?.handsRequired == grip.hands)
        val ac = ArmorClass(number("armorClass"))
        return CombatState(
            mapOf(
                source to CombatantFactory.assemble(actors.first(), ac, Point3(0.0, 0.0, 0.0), 0.0),
                target to CombatantFactory.assemble(actors.last(), ac, Point3(range.toDouble(), 0.0, 0.0), 0.0),
            ),
            state.entities,
        )
    }
    private fun number(field: String) = raw.required(field).also { require(it.isInt) }.intValue()
    private fun text(field: String) = requireNotNull(raw.required(field).textValue())
}
