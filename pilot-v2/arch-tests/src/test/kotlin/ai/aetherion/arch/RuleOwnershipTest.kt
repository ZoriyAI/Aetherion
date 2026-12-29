package ai.aetherion.arch

import com.tngtech.archunit.core.importer.ClassFileImporter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

/** ADR-0128. Tests may keep independent numerical oracles. */
class RuleOwnershipTest {
    private val root = Path.of(requireNotNull(System.getProperty("aetherion.root"))).toAbsolutePath().normalize()

    @Test
    fun characterArithmeticAndJevProviderHaveOneOwner() {
        val violations = ArchitecturePolicy.modules.keys.flatMap { module ->
            ArchitecturePolicy.sources(module).flatMap { (path, source) ->
                ownershipViolations(root.relativize(path).joinToString("/"), source)
            }
        }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }

    @Test
    fun mutationsOutsideOwnersAreDetectedEvenWithTheSameFileName() {
        val duplicate = """
            fun mod(score: Int) = Math.floorDiv(
              score /* same rule */ - 10, 2)
            fun bonus(level: Int) = 2 + (level - 1) / 4
            val snapshot = "typesafe/jev-1.16-20261216"
            val api = "https://openrouter.ai/api/v1/decisions"
        """
        assertEquals(4, ownershipViolations("other/CharacterNumbers.kt", duplicate).size)
        assertEquals(1, ownershipViolations("other/Actor.kt", "fun m(v: Int) = (v - 10) / 2").size)
        assertTrue(ownershipViolations("other/Actor.kt", "// (v - 10)/2\nval half = damage / 2").isEmpty())
    }

    @Test
    fun onlyCommonAwardOperationMayAdvanceResourcesAndSpellSlots() {
        val classes = ClassFileImporter().importPackages("ai.aetherion.server")
        for (target in setOf("CharacterLevelSlots", "ClassResourceProgression")) {
            val callers = classes.flatMap { it.methodCallsFromSelf }
                .filter { it.target.owner.name == "ai.aetherion.server.$target" && it.target.name == "advance" }
                .map { it.origin.owner.name + "." + it.origin.name }.toSet()
            assertEquals(setOf("ai.aetherion.server.LevelAwardKt.apply"), callers, target)
        }
        val awards = classes.filter { it.isAssignableTo("ai.aetherion.server.LevelAward") && !it.isInterface }
        assertTrue(awards.size >= 2)
        for (award in awards) {
            assertTrue(award.methods.none { it.name == "apply" }, award.name)
            val writes = award.methodCallsFromSelf.filter { it.target.owner.name == "ai.aetherion.server.ActorRuntimeState" }
            assertTrue(writes.isEmpty(), writes.joinToString())
        }
    }

    @Test
    fun browserCannotRecreateClassRewardsOrAssignSubclassEligibility() {
        val source = root.resolve("mobile-shell/src/browser")
        require(Files.isRegularFile(source.resolve("campaign-growth.mjs")))
        val violations = Files.walk(source).use { files ->
            files.filter { it.toString().endsWith(".mjs") }
                .filter { duplicatesGrowth(Files.readString(it)) }.toList()
        }
        assertTrue(violations.isEmpty(), violations.joinToString())
        assertTrue(duplicatesGrowth("const subclasses = { BARBARIAN: 'BERSERKER', FIGHTER:'CHAMPION' }"))
        assertTrue(duplicatesGrowth("const hp = g.fixedGain + resilience"))
        assertTrue(duplicatesGrowth("return subclass === 'DRACONIC' ? 3 : 0"))
    }
}

private fun duplicatesGrowth(source: String): Boolean = Regex(
    """\b(?:fixedGain|gain|face)\s*\+\s*(?:resilience|(?:g\.)?modifier)\b|\bfixedGain\s*\+\s*\d+|""" +
        """['"]?BARBARIAN['"]?\s*:\s*['"]BERSERKER['"]|['"]DRACONIC['"]\s*\?\s*3\b""",
).containsMatchIn(ArchitecturePolicy.withoutComments(source))

private const val DOMAIN = "core-domain/src/main/kotlin/ai/aetherion/domain"
private const val SERVER = "server-app/src/main/kotlin/ai/aetherion/server"

private val rules = listOf(
    Regex("""-\s*10\s*(?:,\s*2\s*\)|\)\s*(?:/\s*2\b|\.floorDiv\(\s*2\s*\)))""") to "$DOMAIN/CharacterNumbers.kt",
    Regex("""\b2\s*\+\s*\([^()]*?-\s*1\s*\)\s*/\s*4\b""") to "$DOMAIN/CharacterNumbers.kt",
    Regex("""typesafe/jev-\d+\.\d+-\d{8}""") to "$SERVER/JevAdvisor.kt",
    Regex("""openrouter\.ai/api/v1/decisions""") to "$SERVER/JevServer.kt",
)

private fun ownershipViolations(path: String, source: String): List<String> {
    val text = ArchitecturePolicy.withoutComments(source)
    return rules.filter { (expression, owner) -> owner != path && expression.containsMatchIn(text) }
        .map { (_, owner) -> "$path duplicates a rule owned by $owner" }
}
