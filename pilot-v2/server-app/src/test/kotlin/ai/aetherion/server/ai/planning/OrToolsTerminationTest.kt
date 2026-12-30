package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.atomic.AtomicReference
import java.util.stream.Stream

/** Deterministic ownership checks complement the real OS cancellation and late-launch tests. */
class OrToolsTerminationTest {
    @Test
    fun completedProcessNeverEnumeratesTheHostProcessTree() {
        val completed = ObservedProcess(false)
        val slot = AtomicReference<Process?>(completed)
        OrToolsTermination.stop(slot)
        assertEquals(0, completed.scans)
        assertNull(slot.get())
    }

    @Test
    fun onlyOneReaperClaimsALateProcessAndScansDescendants() {
        val slot = AtomicReference<Process?>()
        OrToolsTermination.stop(slot)
        val late = ObservedProcess(true)
        slot.set(late)
        OrToolsTermination.stop(slot)
        OrToolsTermination.stop(slot)
        assertNull(slot.get())
        assertFalse(late.isAlive)
        assertEquals(1, late.scans)
        assertEquals(1, late.signals)
    }

    private class ObservedProcess(private var running: Boolean) : Process() {
        var scans = 0
        var signals = 0

        override fun descendants(): Stream<ProcessHandle> {
            scans++
            return Stream.empty()
        }

        override fun destroy() {
            signals++
            running = false
        }

        override fun isAlive() = running
        override fun getOutputStream() = OutputStream.nullOutputStream()
        override fun getInputStream() = InputStream.nullInputStream()
        override fun getErrorStream() = InputStream.nullInputStream()
        override fun waitFor() = exitValue()
        override fun exitValue() = if (running) throw IllegalThreadStateException() else 0
    }
}
