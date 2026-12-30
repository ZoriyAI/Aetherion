package ai.aetherion.arch

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.TimeUnit

/**
 * Runs the existing project compiler against production artifacts with no friend-module access.
 * Each forbidden operation fails independently; the positive codec/factory probe rules out a broken
 * classpath as evidence of protection. Compiler output stays in retained build artifacts, never saves.
 */
internal class HostileConsumerCompileTest {
    private val root = Path.of(requireNotNull(System.getProperty("aetherion.root")))
    private val fixtures = root.resolve("arch-tests/src/test/resources/hostile-consumer")

    @Test
    fun actorConstructorIsInaccessibleToAnExternalConsumer() = rejects("HostileActor.kt", "ActorState")

    @Test
    fun combatantConstructorIsInaccessibleToAnExternalConsumer() = rejects("HostileCombatant.kt", "Combatant")

    @Test
    fun combatantCopyIsInaccessibleToAnExternalConsumer() = rejects("HostileCopy.kt", "copy")

    @Test
    fun sanctionedCodecAndFactoryAreAvailableToAnExternalConsumer() {
        val outcome = compileFixture("SanctionedRestore.kt")
        assertEquals(0, outcome.exitCode, "Sanctioned reconstruction failed:\n${outcome.output}")
    }

    private fun rejects(fixture: String, symbol: String) {
        val outcome = compileFixture(fixture)
        assertNotEquals(0, outcome.exitCode, "Forbidden consumer compiled: $fixture\n${outcome.output}")
        assertTrue(
            outcome.output.contains("internal") && outcome.output.contains(symbol),
            "Expected visibility rejection of $symbol in $fixture:\n${outcome.output}",
        )
    }

    private data class CompileOutcome(val exitCode: Int, val output: String)

    private fun compileFixture(name: String): CompileOutcome {
        val retained = root.resolve("arch-tests/build/hostile-consumer")
        Files.createDirectories(retained)
        val output = Files.createTempDirectory(retained, name.removeSuffix(".kt") + "-")
        val log = output.resolve("compiler.log")
        val compiler = requireNotNull(System.getProperty("aetherion.compiler.classpath"))
        val consumer = requireNotNull(System.getProperty("aetherion.consumer.classpath"))
        val java = Path.of(System.getProperty("java.home"), "bin", "java").toString()
        val command = listOf(
            java, "-Xmx384m", "-XX:ActiveProcessorCount=2", "-cp", compiler,
            "org.jetbrains.kotlin.cli.jvm.K2JVMCompiler", "-no-stdlib", "-no-reflect", "-nowarn",
            "-jvm-target", "21", "-classpath", consumer, "-d", output.toString(), fixtures.resolve(name).toString(),
        )
        val process = ProcessBuilder(command).redirectErrorStream(true).redirectOutput(log.toFile()).start()
        try {
            if (!process.waitFor(60, TimeUnit.SECONDS)) {
                process.destroyForcibly()
                check(process.waitFor(10, TimeUnit.SECONDS)) { "Compiler did not terminate: $name; $log" }
                error("Compiler timed out: $name; $log")
            }
            return CompileOutcome(process.exitValue(), Files.readString(log))
        } finally {
            if (process.isAlive) process.destroyForcibly()
        }
    }
}
