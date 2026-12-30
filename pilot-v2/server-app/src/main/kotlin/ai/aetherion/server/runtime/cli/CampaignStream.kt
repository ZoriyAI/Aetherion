package ai.aetherion.server

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream

internal const val REQUEST_LIMIT = 65536
private const val REPLY_LIMIT = 262144

/** The parent selects the save directory at launch. Never carry a view or connection into the next request. */
internal fun campaignStreamConsole(args: Array<String>) {
    require(args.size == 3)
    campaignFrames(System.`in`, System.out) { payload -> campaignResponse(args, payload) }
}

internal fun campaignFrames(source: InputStream, sink: OutputStream, handle: (ByteArray) -> String) {
    val input = DataInputStream(source)
    val output = DataOutputStream(sink)
    for (sequence in 1..Int.MAX_VALUE) {
        val payload = input.nextPayload(sequence) ?: break
        val reply = handle(payload).toByteArray()
        if (reply.size !in 1..REPLY_LIMIT) break
        output.writeInt(sequence)
        output.writeInt(reply.size)
        output.write(reply)
        output.flush()
    }
}

private fun DataInputStream.nextPayload(sequence: Int): ByteArray? {
    return try {
        if (readInt() != sequence) return null
        val length = readInt()
        if (length !in 1..REQUEST_LIMIT) return null
        ByteArray(length).also { readFully(it) }
    } catch (_: EOFException) {
        // A closed pipe ends the session. A partial request must never reach the dispatcher.
        null
    }
}
