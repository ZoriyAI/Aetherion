package ai.aetherion.server

import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.node.ObjectNode

private val sheetFields = CharacterSheetInput::class.java.recordComponents.map { it.name }.toSet() - setOf("featureNames", "fightingStyle")

/** A campaign-local instance, not the catalog blueprint. The client cannot set the owner or instance. */
@JvmRecord
internal data class HeldWeapon(val owner: String, val instanceId: String, val id: String, val ability: String) {
    init {
        require(owner.matches(Regex("p[1-4]")))
        require(instanceId.matches(Regex("item:[0-9a-f]{32}")))
    }

    fun view() = mapOf("instanceId" to instanceId, "id" to id, "ability" to ability)
}

private fun CampaignCommand.startingWeapon(fields: ObjectNode): HeldWeapon? {
    if (!fields.has("weapon") && !fields.has("weaponAbility")) return null
    val id = requireNotNull(fields.remove("weapon")?.textValue())
    val ability = requireNotNull(fields.remove("weaponAbility")?.textValue())
    return HeldWeapon(seat, "item:" + operation, id, ability)
}

private fun CampaignSessionV2.selectCure(fields: ObjectNode, engine: CampaignBattle): Set<String> {
    val choice = fields.remove("preparedCureWounds") ?: return prepared
    require(choice.isBoolean && choice.booleanValue())
    require(engine.canPrepareCure(basisOf(base.active)))
    return prepared + base.active
}

internal fun CampaignSessionV2.addSheet(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    require(base.active !in base.sheets && base.plan == null && cmd.seat == base.active)
    val fields = cmd.input.deepCopy<ObjectNode>()
    val style = fields.remove("fightingStyle")?.let { FightingStyle.valueOf(it.text()) }
    require(style == null || basisOf(base.active) == ClassBasis.FIGHTER)
    StandardArray.validateAndRemove(fields)
    val chosen = selectTraining(fields.remove("masteries"))
    val cures = selectCure(fields, engine)
    val choices = selectSpells(fields.remove("spells"), engine)
    val names = readFeatureNames(fields.remove("featureNames"), basisOf(base.active))
    val selection = cmd.startingWeapon(fields)
    val ledger = withFunds(fields, selection)
    require(fields.fieldNames().asSequence().toSet() == sheetFields)
    fields.putNull("featureNames")
    val input = fields.playerSheetInput(names, style)
    val next = base.copy(sheets = base.sheets + (base.active to input))
    val sheet = requireNotNull(next.activeSheet(engine.armorTable))
    val items = if (selection == null) {
        equipped
    } else {
        engine.weapons.resolve(sheet, selection.id, selection.ability)
        equipped + (cmd.seat to selection)
    }
    return copy(
        base = next,
        actors = actors + (base.active to ActorRuntimeState.fresh(sheet)),
        equipped = items,
        prepared = cures,
        spells = choices,
        training = chosen,
        market = ledger,
    )
}

// Only player input translates JSON failures. Persisted snapshot failures keep their integrity boundary.
private fun ObjectNode.playerSheetInput(names: Map<String, String>?, style: FightingStyle?): CharacterSheetInput = try {
    trialJson.treeToValue(this, CharacterSheetInput::class.java).copy(featureNames = names, fightingStyle = style)
} catch (invalid: JsonProcessingException) {
    throw IllegalArgumentException("Invalid character sheet choices", invalid)
}

@JvmRecord
internal data class CampaignResident(val instanceId: String, val hp: Int, val maxHp: Int) {
    init {
        require(ResidentKey.entries.any { it.instance == instanceId } && maxHp > 0 && hp in 0..maxHp)
    }
}

internal fun CampaignSessionV2.withEncounter(next: CampaignSessionV1, result: BattleOutcome) = copy(
    base = next,
    battle = result.journal,
    party = null,
    replayGear = null,
    growth = growth?.afterEncounterChange(),
    aftercare = null,
    activity = null,
    actors = actors + (base.active to if (result.ended) result.actor.followingRageTurn() else result.actor),
    residents = residents.observe(result),
)
