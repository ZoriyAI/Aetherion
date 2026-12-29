package ai.aetherion.server

import ai.aetherion.domain.CampaignSave
import com.fasterxml.jackson.databind.node.ObjectNode

/** Materialize a single known resident in memory. Persist only on the next successful command. */
internal fun migrateCampaign(save: CampaignSave, engine: CampaignBattle): CampaignSessionV2 {
    val root = trialJson.readTree(save.payload)
    require(root is ObjectNode && !root.has("residents") && !root.has("prepared"))
    root.putArray("prepared")
    val old = root.required("battle")
    val v2 = save.engineVersion == "campaign-v2"
    if (v2) {
        require(!root.has("equipped") && !root.has("resident"))
        root.putObject("equipped")
    }
    val health = if (v2) null else root.required("resident")
    root.remove("resident")
    migrateBattle(old, v2)
    val cast = SceneResidents(
        previous = root.path("base").required("previous").map { emptyList() },
        pending = ResidentKey.OPENING.takeIf { root.path("activity").asText() == "DUEL" },
    )
    root.set<ObjectNode>("residents", trialJson.valueToTree(cast))
    val state = readPreParty(root)
    if (!v2) require(requireNotNull(health).isNull == (state.battle == null))
    val journal = state.battle ?: return state
    val result = engine.resume(state.sheet(engine.armorTable, journal.initial.hero), journal)
    if (!v2) require(trialJson.treeToValue(health, CampaignResident::class.java) == result.resident)
    return state.copy(residents = cast.observe(result).copy(pending = cast.pending))
}

private fun migrateBattle(old: com.fasterxml.jackson.databind.JsonNode, v2: Boolean) {
    if (!old.isNull) {
        require(old is ObjectNode && !old.has("opponent"))
        old.put("opponent", ResidentKey.OPENING.name)
        if (v2) {
            require(!old.has("residentHp"))
            old.putNull("residentHp")
        }
    }
}

internal fun readPreParty(root: ObjectNode): CampaignSessionV2 {
    require(!root.hasNonNull("actionTerm"))
    require(
        listOf("tacticalMind", "windResult", "mindResult", "parleyMind", "parleyMindRevision", "handsResult", "aftercare").none {
            root.hasNonNull(it)
        },
    )
    require(!root.hasNonNull("finale") && !root.hasNonNull("growth") && !root.hasNonNull("remarks"))
    require(
        listOf("services", "commissions", "placeHistory", "parleys", "journey", "market", "pack", "replayGear", "party", "rally").none {
            root.hasNonNull(it)
        },
    )
    require(!root.has("spells") || root.path("spells").isObject && root.path("spells").isEmpty)
    require(!root.has("training") || root.path("training").isObject && root.path("training").isEmpty)
    return CampaignDelta.decodeHistory(root)
}
