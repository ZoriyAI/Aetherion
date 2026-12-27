package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import com.fasterxml.jackson.annotation.JsonPropertyOrder
import java.security.MessageDigest
import java.util.HexFormat

/** Canonical typed field order is part of the source-review fingerprint, not a browser contract. */
@JsonPropertyOrder("hitPoints", "armorClass", "walk", "strength", "dexterity", "intelligence", "challengeRating")
@JvmRecord
internal data class CampaignCommonerBaseline(
    val hitPoints: Int,
    val armorClass: Int,
    val walk: Int,
    val strength: Int,
    val dexterity: Int,
    val intelligence: Int,
    val challengeRating: Double,
)

/** Narrow ADR-0039/0060 authority: exact key/status and reviewed fields only, never the full reference row. */
internal object CampaignCommonerBaselinePolicy {
    val KEY = BlueprintId("monster:commoner")
    private const val REVIEWED_SHA256 = "49b4cf6291cad27c638493e56fbc6fd209cc67c2a0060a8482b8301a88495f18"

    fun read(candidate: CatalogRecord?): CampaignCommonerBaseline {
        val row = requireNotNull(candidate) { "Missing reviewed commoner baseline" }
        require(row.id == KEY && row.domain == CatalogDomain.MONSTER && row.admission == CatalogAdmission.REFERENCE)
        val monster = requireNotNull(row.facts.monster)
        val scores = requireNotNull(monster.abilities)
        val baseline = CampaignCommonerBaseline(
            monster.hitPoints.value,
            monster.armorClass.value,
            requireNotNull(monster.walk).value,
            scores.strength.value,
            scores.dexterity.value,
            scores.intelligence.value,
            monster.challengeRating,
        )
        require(fingerprint(baseline) == REVIEWED_SHA256) { "Commoner baseline requires source review" }
        return baseline
    }

    fun fingerprint(baseline: CampaignCommonerBaseline): String = HexFormat.of().formatHex(
        MessageDigest.getInstance("SHA-256").digest(trialJson.writeValueAsBytes(baseline)),
    )
}
