package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

private val sheetFields = CharacterSheetInput::class.java.recordComponents.map { it.name }.toSet()

/** A campaign-local instance, not the catalog blueprint. The client cannot set the owner or instance. */
@JvmRecord
internal data class HeldWeapon(val owner: String, val instanceId: String, val id: String, val ability: String) {
    init {
        require(owner.matches(Regex("p[1-4]")))
        require(instanceId.matches(Regex("item:[0-9a-f]{32}")))
    }

    fun view() = mapOf("instanceId" to instanceId, "id" to id, "ability" to ability)
}

internal fun CampaignSessionV2.addSheet(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    require(base.active !in base.sheets && base.plan == null && cmd.seat == base.active)
    val fields = cmd.input.deepCopy<ObjectNode>()
    val selection = if (fields.has("weapon") || fields.has("weaponAbility")) {
        val id = requireNotNull(fields.remove("weapon")?.textValue())
        val ability = requireNotNull(fields.remove("weaponAbility")?.textValue())
        HeldWeapon(cmd.seat, "item:" + cmd.operation, id, ability)
    } else {
        null
    }
    require(fields.fieldNames().asSequence().toSet() == sheetFields)
    val input = trialJson.treeToValue(fields, CharacterSheetInput::class.java)
    val next = base.copy(sheets = base.sheets + (base.active to input))
    val sheet = requireNotNull(next.activeSheet(engine.armorTable))
    val items = if (selection == null) {
        equipped
    } else {
        engine.weapons.resolve(sheet, selection.id, selection.ability)
        equipped + (cmd.seat to selection)
    }
    return copy(base = next, actors = actors + (base.active to ActorRuntimeState.fresh(sheet)), equipped = items)
}

/** The opening resident is the single identified person in the current Setting contract. */
@JvmRecord
internal data class CampaignResident(val instanceId: String, val hp: Int, val maxHp: Int) {
    init {
        require(instanceId == "resident:opening" && maxHp > 0 && hp in 0..maxHp)
    }
}

internal fun CampaignSessionV2.residentContext(): Map<String, Any> {
    val previous = resident ?: return emptyMap()
    return mapOf(
        "person" to base.story.world.person,
        "down" to (previous.hp == 0),
        "wounded" to (previous.hp in 1 until previous.maxHp),
    )
}

internal fun CampaignSessionV2.canDuel() = resident?.hp != 0

internal fun CampaignSessionV2.withEncounter(next: CampaignSessionV1, result: BattleOutcome) = copy(
    base = next,
    battle = result.journal,
    activity = null,
    actors = actors + (base.active to result.actor),
    resident = result.resident,
)
