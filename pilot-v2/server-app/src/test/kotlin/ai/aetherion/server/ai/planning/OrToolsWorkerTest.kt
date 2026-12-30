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

/** A timed-out OS launch retains the sole worker until it really returns, even when it ignores interrupt. */
@Timeout(6)
internal class OrToolsWorkerTest {
    @Test
    fun timedOutUninterruptibleLaunchRejectsNewAttemptsThenKillsLateChildAndRecovers() {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val spawned = CountDownLatch(1)
        val lateChild = AtomicReference<Process>()
        val firstIssue = AtomicReference<OrToolsIssue>()
        val caller = Thread {
            try {
                OrToolsChild().exchange(byteArrayOf()) {
                    entered.countDown()
                    awaitIgnoringInterrupt(release)
                    spawn("import time; time.sleep(20)").also {
                        lateChild.set(it)
                        spawned.countDown()
                    }
                }
            } catch (failure: OrToolsFailure) {
                firstIssue.set(failure.issue)
            }
        }
        caller.start()
        try {
            assertTrue(entered.await(1, TimeUnit.SECONDS))
            caller.join(2600)
            assertFalse(caller.isAlive)
            assertEquals(OrToolsIssue.DEADLINE, firstIssue.get())
            assertOccupiedWithoutStartingAnotherLaunch()
        } finally {
            release.countDown()
        }
        assertTrue(spawned.await(1, TimeUnit.SECONDS))
        assertTrue(lateChild.get().waitFor(500, TimeUnit.MILLISECONDS))
        assertEquals("ok", healthyAfterRelease())
    }

    @Test
    fun alreadyInterruptedCallerDoesNotScheduleALaunch() {
        val launched = AtomicBoolean()
        Thread.currentThread().interrupt()
        try {
            val failure = assertThrows(OrToolsFailure::class.java) {
                OrToolsChild().exchange(byteArrayOf()) {
                    launched.set(true)
                    spawn("raise SystemExit(0)")
                }
            }
            assertEquals(OrToolsIssue.CANCELLED, failure.issue)
            assertTrue(Thread.currentThread().isInterrupted)
            assertFalse(launched.get())
        } finally {
            Thread.interrupted()
        }
    }

    private fun assertOccupiedWithoutStartingAnotherLaunch() {
        val launched = AtomicBoolean()
        repeat(16) {
            val failure = assertThrows(OrToolsFailure::class.java) {
                OrToolsChild().exchange(byteArrayOf()) {
                    launched.set(true)
                    spawn("raise SystemExit(0)")
                }
            }
            assertEquals(OrToolsIssue.BUSY, failure.issue)
        }
        assertFalse(launched.get())
    }

    /** Model an OS start that ignores Future cancellation until the test explicitly releases it. */
    private fun awaitIgnoringInterrupt(release: CountDownLatch) {
        var released = false
        while (!released) {
            try {
                released = release.await(4, TimeUnit.SECONDS)
            } catch (_: InterruptedException) {
                released = false
            }
        }
    }

    /** The single worker may briefly remain occupied while the completed task unwinds. */
    private fun healthyAfterRelease(): String {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1)
        while (true) {
            try {
                return OrToolsChild().exchange(byteArrayOf()) { spawn("import sys; sys.stdout.write('ok')") }.toString(Charsets.UTF_8)
            } catch (failure: OrToolsFailure) {
                allowLateCleanup(failure, deadline)
            }
        }
    }

    private fun allowLateCleanup(failure: OrToolsFailure, deadline: Long) {
        if (failure.issue != OrToolsIssue.BUSY || System.nanoTime() >= deadline) throw failure
        Thread.sleep(5)
    }

    private fun spawn(script: String): Process {
        val python = System.getenv("AETHERION_TEST_PYTHON") ?: "python3"
        val builder = ProcessBuilder(python, "-I", "-B", "-c", script)
        builder.environment().clear()
        return builder.redirectError(ProcessBuilder.Redirect.DISCARD).start()
    }
}
