package ai.aetherion.server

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

    /** Reserve the last 50 ms of cleanup for stream release after the child has been stopped. */
    fun finish(worker: Thread) {
        val interrupted = Thread.interrupted()
        try {
            worker.join(50)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        } finally {
            if (interrupted) Thread.currentThread().interrupt()
        }
    }
}
