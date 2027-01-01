package ai.aetherion.arch

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

/** ADR-0128: Choice admission owns evidence; scenario interpreters own their support and uncertainty policies. */
class JevChoiceOwnershipTest {
    private val root = Path.of(requireNotNull(System.getProperty("aetherion.root"))).toAbsolutePath().normalize()

    @Test
    fun choiceEvidenceHasOneExactOwnerAcrossProductionModules() {
        assertTrue(Files.isRegularFile(root.resolve(CHOICE_OWNER)))
        val violations = ArchitecturePolicy.modules.keys.flatMap { module ->
            ArchitecturePolicy.sources(module).flatMap { (path, source) ->
                choiceOwnershipViolations(root.relativize(path).joinToString("/"), source)
            }
        }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }

    @Test
    fun allChoiceConsumersDelegateAdmissionToTheSharedDecision() {
        for (consumer in listOf("JevAdvisor.kt", "JevResidentFocus.kt", "JevWorldChoice.kt")) {
            val text = ArchitecturePolicy.withoutComments(Files.readString(root.resolve("$JEV_DIRECTORY/$consumer")))
            assertTrue(Regex("""\bJevChoiceDecision\s*\.\s*read\s*\(""").containsMatchIn(text), consumer)
        }
    }

    @Test
    fun rawEvidenceReadsAndCopiedToleranceAreDetectedOutsideTheExactOwner() {
        val mutants = listOf(
            "val weights = answer.required(\"probabilities\")",
            "val confidence = answer /* no coercion */ . path (\"confidence\").decimalValue()",
            "val selected = answer.get(\"probabilities\").get(key)",
            "val selected = answer[\"probabilities\"][key]",
            "val selected = answer.at(\"/probabilities/alpha\")",
            "private val massTolerance = BigDecimal(\"0.001\")",
            "require((mass - BigDecimal.ONE).abs() <= BigDecimal(\"0.001\"))",
        )
        for (path in listOf("$JEV_DIRECTORY/JevWorldChoice.kt", "other/JevChoiceDecision.kt")) {
            for (mutant in mutants) {
                assertEquals(1, choiceOwnershipViolations(path, mutant).size, "$path: $mutant")
                assertTrue(choiceOwnershipViolations(CHOICE_OWNER, mutant).isEmpty(), mutant)
                assertTrue(choiceOwnershipViolations(path, "// $mutant\nval unrelated = 1").isEmpty(), mutant)
            }
        }
    }

    @Test
    fun requestSerializationAndScenarioThresholdsRemainWithConsumers() {
        val legitimate = """
            val question = mapOf("type" to "choice", "criteria" to choices)
            val example = mapOf("confidence" to confidence, "probabilities" to probabilities)
            node.put("confidence", confidence)
            node.set<JsonNode>("probabilities", weights)
            val decision = JevChoiceDecision.read(answer, choices.keys)
            if (decision.confidence.value < BigDecimal("0.80")) return null
            if (decision.selectedProbability.value < support) return null
            require(decision.isUniqueMaximum)
        """.trimIndent()
        assertTrue(choiceOwnershipViolations("$JEV_DIRECTORY/JevWorldChoice.kt", legitimate).isEmpty())
        assertTrue(choiceOwnershipViolations("other/Forecast.kt", "val confidence = answer.path(\"confidence\")").isEmpty())
    }
}

private const val JEV_DIRECTORY = "server-app/src/main/kotlin/ai/aetherion/server/ai/jev"
private const val CHOICE_OWNER = "$JEV_DIRECTORY/JevChoiceDecision.kt"

/** Source checks cover admission copies without treating outgoing serialization or ordinary confidence fields as reads. */
private fun choiceOwnershipViolations(path: String, source: String): List<String> {
    if (path == CHOICE_OWNER) return emptyList()
    val text = ArchitecturePolicy.withoutComments(source)
    val jevSource = path.substringAfterLast('/').startsWith("Jev") ||
        path.startsWith("$JEV_DIRECTORY/") ||
        Regex("""\b(?:JevChoiceDecision|JevProbability)\b""").containsMatchIn(text)
    if (!jevSource) return emptyList()
    val rawRead = Regex(
        """\.\s*(?:required|path|get|findValue|findPath)\s*\(\s*"(?:probabilities|confidence)"|""" +
            """\[\s*"(?:probabilities|confidence)"\s*]|\.\s*at\s*\(\s*"/(?:probabilities|confidence)(?:/|\")""",
    )
    val copiedTolerance = Regex(
        """\b(?:val|var)\s+massTolerance\b|\bBigDecimal\s*\(\s*"0\.001"\s*\)""",
    )
    return buildList {
        if (rawRead.containsMatchIn(text)) add("$path reads raw Choice evidence owned by $CHOICE_OWNER")
        if (copiedTolerance.containsMatchIn(text)) add("$path duplicates Choice mass tolerance owned by $CHOICE_OWNER")
    }
}
