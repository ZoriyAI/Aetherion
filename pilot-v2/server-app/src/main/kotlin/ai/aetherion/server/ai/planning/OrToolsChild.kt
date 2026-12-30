package ai.aetherion.server

import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * One bounded stdio exchange, including launch and partial reads, for [OrToolsProcess].
 * The caller waits at most 2.3 seconds plus 150 ms for reaping. Cancellation is published before
 * termination, so even a late-returning OS launch destroys its child before writing or reading.
 * The process-wide guard admits at most one worker, including OS launches ignoring interruption.
 * A rejected attempt cannot interrupt or queue behind the existing launch. The worker owns stream closure;
 * closing a stream from the deadline thread could block it. Each instance represents one attempt.
 */
internal class OrToolsChild {
    private val cancelled = AtomicBoolean(false)
    private val process = AtomicReference<Process?>()

    /** Runs trusted launch preparation inside the same deadline; exceptions expose only closed reason codes. */
    fun exchange(input: ByteArray, launch: () -> Process): ByteArray {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(2300)
        if (Thread.currentThread().isInterrupted) throw OrToolsFailure(OrToolsIssue.CANCELLED)
        val task = FutureTask { communicate(input, launch) }
        val worker = OrToolsWorker.execute(task)
        try {
            return task.get((deadline - System.nanoTime()).coerceAtLeast(1), TimeUnit.NANOSECONDS)
        } catch (_: TimeoutException) {
            throw OrToolsFailure(OrToolsIssue.DEADLINE)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw OrToolsFailure(OrToolsIssue.CANCELLED)
        } catch (failure: ExecutionException) {
            throw failure.cause as? OrToolsFailure ?: OrToolsFailure(OrToolsIssue.PROCESS_FAILED)
        } finally {
            cancelled.set(true)
            task.cancel(true)
            OrToolsTermination.stop(process.get())
            OrToolsWorker.finish(worker)
        }
    }

    /** Small bounded writes and reads share the caller's deadline rather than granting a new body timeout. */
    private fun communicate(input: ByteArray, launch: () -> Process): ByteArray {
        if (cancelled.get()) throw OrToolsFailure(OrToolsIssue.CANCELLED)
        val child = launch()
        process.set(child)
        try {
            if (cancelled.get()) throw OrToolsFailure(OrToolsIssue.CANCELLED)
            child.outputStream.use { it.write(input) }
            val output = child.inputStream.use { it.readNBytes(OrToolsProtocol.MAX_OUTPUT + 1) }
            if (output.size > OrToolsProtocol.MAX_OUTPUT) throw OrToolsFailure(OrToolsIssue.OUTPUT_LIMIT)
            if (child.waitFor() != 0) throw OrToolsFailure(OrToolsIssue.PROCESS_FAILED)
            return output
        } finally {
            OrToolsTermination.stop(child)
        }
    }
}

/**
 * Reaps a cancelled worker independently of the pipe lock. The production Python resource has no
 * subprocesses; descendants are also terminated to contain an incorrectly configured interpreter.
 */
internal object OrToolsTermination {
    fun stop(process: Process?) {
        if (process == null) return
        val interrupted = Thread.interrupted()
        try {
            stopDescendants(process)
            if (process.isAlive) process.destroyForcibly()
            if (!process.waitFor(100, TimeUnit.MILLISECONDS)) reportFailure()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            reportFailure()
        } catch (_: Exception) {
            reportFailure()
        } finally {
            if (interrupted) Thread.currentThread().interrupt()
        }
    }

    private fun stopDescendants(process: Process) {
        process.descendants().use { descendants -> descendants.forEach { it.destroyForcibly() } }
    }

    private fun reportFailure() {
        System.getLogger(OrToolsTermination::class.java.name).log(
            System.Logger.Level.ERROR,
            "component=portfolio_solver stage=cleanup reason=CLEANUP_FAILED outcome=unavailable",
        )
    }
}
