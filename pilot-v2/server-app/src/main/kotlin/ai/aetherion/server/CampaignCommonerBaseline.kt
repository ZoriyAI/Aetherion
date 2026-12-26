package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import com.fasterxml.jackson.annotation.JsonPropertyOrder
import java.security.MessageDigest
import java.util.HexFormat

/** Canonical typed field order is part of the source-review fingerprint, not a browser contract. */
@JsonPropertyOrder("hitPoints", "armorClass", "walk", "strength", "dexterity", "challengeRating")
@JvmRecord
internal data class CampaignCommonerBaseline(
    val hitPoints: Int,
    val armorClass: Int,
    val walk: Int,
    val strength: Int,
    val dexterity: Int,
    val challengeRating: Double,
)

/** Narrow ADR-0039 authority: exact key/status and reviewed fields only, never the full reference row. */
internal object CampaignCommonerBaselinePolicy {
    val KEY = BlueprintId("monster:commoner")
    private const val REVIEWED_SHA256 = "6ac0516a9a93015866929edf371bcfb3192de128fee26ad822d9d0466b4f61b4"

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
            monster.challengeRating,
        )
        require(fingerprint(baseline) == REVIEWED_SHA256) { "Commoner baseline requires source review" }
        return baseline
    }

    fun fingerprint(baseline: CampaignCommonerBaseline): String = HexFormat.of().formatHex(
        MessageDigest.getInstance("SHA-256").digest(trialJson.writeValueAsBytes(baseline)),
    )
}
