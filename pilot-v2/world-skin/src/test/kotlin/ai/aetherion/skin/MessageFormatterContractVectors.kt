package ai.aetherion.skin

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.nio.file.Path

/** Both JVM and TypeScript read this same checked-in JSON; no embedded copy of its vectors. */
internal class MessageFormatterContractVectors {
    private val rootDirectory = requireNotNull(System.getProperty("aetherion.root"))
    private val root = ObjectMapper().readTree(Path.of(rootDirectory, "contracts/message-formatter.contract.json").toFile())
    val cases: JsonNode = root.get("cases")
    val invalidBundles: JsonNode = root.get("invalidBundles")

    init {
        require(root.get("schemaVersion").asInt() == 1) { "unsupported_message_contract_version" }
        require(root.get("locales").map { it.asText() }.toSet() == SkinLocale.entries.map { it.languageTag }.toSet())
    }

    fun locale(tag: String): SkinLocale = SkinLocale.entries.single { it.languageTag == tag }

    fun bundle(omitLocale: String? = null, omitKey: String? = null): MessageBundle = MessageBundle(
        SkinLocale.entries.associateWith { locale ->
            root.get("messages").get(locale.languageTag).fields().asSequence()
                .filterNot { locale.languageTag == omitLocale && it.key == omitKey }
                .associate { MessageKey(it.key) to template(it.value) }
        },
    )

    fun arguments(vector: JsonNode): Map<String, MessageArgument> =
        vector.get("arguments").fields().asSequence().associate { (name, value) ->
            name to if (value.isTextual) MessageArgument.Text(value.asText()) else count(value)
        }

    private fun count(value: JsonNode): MessageArgument.Count {
        require(value.isIntegralNumber && value.canConvertToLong()) { "contract_argument_requires_integer_or_text" }
        return MessageArgument.Count(value.longValue())
    }

    private fun template(node: JsonNode): MessageTemplate = when (node.get("kind").asText()) {
        "icu" -> MessageTemplate.Icu(node.get("value").asText())
        "literal" -> MessageTemplate.Literal(node.get("value").asText())
        else -> error("unsupported_contract_template_kind")
    }
}
