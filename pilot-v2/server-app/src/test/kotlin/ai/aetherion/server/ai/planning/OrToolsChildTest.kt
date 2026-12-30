package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Timeout
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** Real synthetic children exercise pipe limits and cancellation without loading OR-Tools or game data. */
@Timeout(6)
internal class OrToolsChildTest {
    private val python = System.getenv("AETHERION_TEST_PYTHON") ?: "python3"

    @Test
    fun smallCompleteResponseSucceedsAndChildIsReaped() {
        val child = AtomicReference<Process>()
        val output = OrToolsChild().exchange(byteArrayOf(1, 2)) {
            spawn("import sys; assert sys.stdin.buffer.read()==bytes([1,2]); sys.stdout.write('done')").also(child::set)
        }
        assertEquals("done", output.toString(Charsets.UTF_8))
        assertFalse(child.get().isAlive)
    }

    @Test
    fun oversizedOutputAndNonZeroExitAreExplicitFailures() {
        listOf(
            "import sys; sys.stdout.write('x'*100000)" to OrToolsIssue.OUTPUT_LIMIT,
            "raise SystemExit(7)" to OrToolsIssue.PROCESS_FAILED,
        ).forEach { (script, issue) ->
            val child = AtomicReference<Process>()
            val failure = assertThrows(OrToolsFailure::class.java) {
                OrToolsChild().exchange(byteArrayOf()) { spawn(script).also(child::set) }
            }
            assertEquals(issue, failure.issue)
            assertFalse(child.get().isAlive)
        }
    }

    @Test
    fun partialBodyHasNoFreshTimeoutAndCannotLeaveAChildAlive() {
        val child = AtomicReference<Process>()
        val started = System.nanoTime()
        val failure = assertThrows(OrToolsFailure::class.java) {
            OrToolsChild().exchange(byteArrayOf()) {
                spawn("import sys,time; sys.stdout.write('{'); sys.stdout.flush(); time.sleep(20)").also(child::set)
            }
        }
        assertEquals(OrToolsIssue.DEADLINE, failure.issue)
        assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started) < 2500)
        assertFalse(child.get().isAlive)
        assertImmediateReuse()
    }

    @Test
    fun interruptedCallerPreservesCancellationAndReapsItsChild() {
        val child = AtomicReference<Process>()
        val launched = CountDownLatch(1)
        val issue = AtomicReference<OrToolsIssue>()
        val interrupted = AtomicBoolean()
        val caller = Thread {
            try {
                OrToolsChild().exchange(byteArrayOf()) {
                    spawn("import time; time.sleep(20)").also {
                        child.set(it)
                        launched.countDown()
                    }
                }
            } catch (failure: OrToolsFailure) {
                issue.set(failure.issue)
                interrupted.set(Thread.currentThread().isInterrupted)
            }
        }
        caller.start()
        assertTrue(launched.await(2, TimeUnit.SECONDS))
        caller.interrupt()
        caller.join(1000)
        assertFalse(caller.isAlive)
        assertEquals(OrToolsIssue.CANCELLED, issue.get())
        assertTrue(interrupted.get())
        assertTrue(child.get().waitFor(500, TimeUnit.MILLISECONDS))
        assertFalse(child.get().isAlive)
        assertImmediateReuse()
    }

    /** Normal cancellation reaps the worker before the next advisory question arrives. */
    private fun assertImmediateReuse() {
        val next = OrToolsChild().exchange(byteArrayOf()) { spawn("print(42)") }
        assertEquals("42", next.toString(Charsets.UTF_8).trim())
    }

    /** Independent test interpreter receives no inherited configuration or shell syntax. */
    private fun spawn(script: String): Process {
        val builder = ProcessBuilder(python, "-I", "-B", "-c", script)
        builder.environment().clear()
        return builder.redirectError(ProcessBuilder.Redirect.DISCARD).start()
    }
}
