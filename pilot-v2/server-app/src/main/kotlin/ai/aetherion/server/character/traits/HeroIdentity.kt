package ai.aetherion.server

import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.databind.DeserializationContext
import com.fasterxml.jackson.databind.JsonDeserializer

/** Player-supplied presentation only. Absence never derives a choice from a name, class or skin. */
internal enum class HeroGender { FEMALE, MALE }

/** Keep legacy hero bytes unchanged while enforcing the same closed contract in commands and saves. */
internal class TrialHeroReader : JsonDeserializer<TrialHero>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): TrialHero {
        val node = context.readTree(parser)
        require(node.isObject)
        require(
            node.fieldNames().asSequence().toSet() - setOf("gender", "heritage", "originId", "species", "elvenLineage") ==
                setOf("seat", "character", "basis", "skin"),
        )
        val skin = node.path("skin")
        require(skin.isNull || skin.isTextual)
        val gender = node.get("gender")?.let {
            HeroGender.valueOf(requireNotNull(it.textValue()))
        }
        val heritage = node.get("heritage")?.let { requireNotNull(it.textValue()) }
        val originId = node.get("originId")?.let { requireNotNull(it.textValue()) }
        return TrialHero(
            requireNotNull(node.path("seat").textValue()),
            requireNotNull(node.path("character").textValue()),
            ClassBasis.valueOf(requireNotNull(node.path("basis").textValue())),
            skin.textValue(),
            gender,
            heritage,
            originId,
            node.get("species")?.let { HeroSpecies.valueOf(requireNotNull(it.textValue())) },
            node.get("elvenLineage")?.let { ElvenLineage.valueOf(requireNotNull(it.textValue())) },
        )
    }
}
