package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream

internal class CampaignStreamTest {
    private fun frame(number: Int, bytes: ByteArray, length: Int = bytes.size): ByteArray {
        val buffer = ByteArrayOutputStream()
        val output = DataOutputStream(buffer)
        output.writeInt(number)
        output.writeInt(length)
        output.write(bytes)
        return buffer.toByteArray()
    }

    private fun exchange(input: ByteArray, handle: (ByteArray) -> String): ByteArray {
        val output = ByteArrayOutputStream()
        campaignFrames(input.inputStream(), output, handle)
        return output.toByteArray()
    }

    @Test
    fun framesKeepRawBytesIncludingMultilineJsonAndUtf8() {
        val start = frame(1, "{\n  \"слово\": \"ночь\"\n}".toByteArray())
        val boundary = frame(2, ByteArray(16384) { 32 })
        val result = exchange(start + boundary) { it.decodeToString() }
        assertArrayEquals(start + boundary, result)
    }

    @Test
    fun truncatedOrInvalidFramesDoNotExecuteEvenIfFollowedByValidData() {
        val good = frame(1, "{}".toByteArray())
        val next = frame(2, "{}".toByteArray())
        val bad = listOf(0, -1, 16385, Int.MAX_VALUE).map { frame(2, byteArrayOf(), it) + next }
        for (tail in bad + listOf(good, frame(3, byteArrayOf(1))) + next.indices.map { next.copyOf(it) }) {
            var calls = 0
            assertArrayEquals(
                good,
                exchange(good + tail) {
                    calls++
                    "{}"
                },
            )
            assertEquals(1, calls)
        }
    }

    @Test
    fun badJsonGetsBoundedErrorWhileBrokenFramingClosesTheStream() {
        val request = frame(1, "{".toByteArray()) + frame(2, "[]".toByteArray())
        val result = exchange(request) { campaignResponse(arrayOf("--campaign-stream", "unused", "unused"), it) }
        val error = "{\"status\":400,\"view\":null}".toByteArray()
        assertArrayEquals(frame(1, error) + frame(2, error), result)
        assertEquals(0, exchange(request) { "я".repeat(131073) }.size)
        assertEquals(0, exchange(request) { "" }.size)
    }
}
