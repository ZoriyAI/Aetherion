package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

/** Read old data without editing it. Do not accept a downgrade carrying inserted v3 fields. */
internal fun migrateCampaignV2(payload: String, engine: CampaignBattle): CampaignSessionV2 {
    val root = trialJson.readTree(payload)
    require(root is ObjectNode && !root.has("equipped") && !root.has("resident"))
    root.putObject("equipped")
    root.putNull("resident")
    val old = root.required("battle")
    if (!old.isNull) {
        require(old is ObjectNode && !old.has("residentHp"))
        old.putNull("residentHp")
    }
    val state = trialJson.treeToValue(root, CampaignSessionV2::class.java)
    val journal = state.battle ?: return state
    val sheet = state.sheet(engine.armorTable, journal.initial.hero)
    return state.copy(resident = engine.resume(sheet, journal).resident)
}
