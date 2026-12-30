package ai.aetherion.server

import java.util.concurrent.TimeUnit

/**
 * Exclusive process-wide admission for [OrToolsChild]. A cancelled Future can complete before
 * the OS has returned from launch. Only termination of the real worker frees admission. There
 * is no queue, replacement worker during a stuck launch, or idle thread between exchanges.
 */
internal object OrToolsWorker {
    private var current: Thread? = null

    /** Starts at most one daemon. Contention never interrupts the active attempt. */
    @Synchronized
    fun execute(task: Runnable): Thread {
        if (current?.isAlive == true) throw OrToolsFailure(OrToolsIssue.BUSY)
        return Thread(task, "ortools-child").apply {
            isDaemon = true
            start()
            current = this
        }
    }

    /** Share a single monotonic cleanup deadline with process termination, even on interrupted calls. */
    fun finish(worker: Thread, until: Long) {
        val interrupted = Thread.interrupted()
        try {
            TimeUnit.NANOSECONDS.timedJoin(worker, (until - System.nanoTime()).coerceAtLeast(0))
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        } finally {
            if (interrupted) Thread.currentThread().interrupt()
        }
    }
}
