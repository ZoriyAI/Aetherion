package ai.aetherion.skin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

abstract class MessageFormatterPortContractTest {
    protected abstract fun createFormatter(): MessageFormatterPort
    private val vectors = MessageFormatterContractVectors()

    @Test
    fun `shared JSON plural select variables literals and failures pass through the server port`() {
        val formatter = createFormatter()
        val bundle = vectors.bundle()
        formatter.validate(bundle)
        vectors.cases.forEach { vector ->
            val operation = {
                formatter.format(
                    bundle,
                    vectors.locale(vector.get("locale").asText()),
                    MessageKey(vector.get("key").asText()),
                    vectors.arguments(vector),
                )
            }
            if (vector.has("error")) {
                val failure = assertThrows(SkinFailure::class.java) { operation() }
                assertEquals(vector.get("error").asText(), failure.reason.name, vector.get("id").asText())
            } else {
                assertEquals(vector.get("expected").asText(), operation(), vector.get("id").asText())
            }
        }
    }

    @Test
    fun `shared JSON rejects a missing key in either locale before formatting`() {
        val formatter = createFormatter()
        vectors.invalidBundles.forEach { vector ->
            val omitted = vector.get("omit")
            val bundle = vectors.bundle(omitted.get("locale").asText(), omitted.get("key").asText())
            val failure = assertThrows(SkinFailure::class.java) { formatter.validate(bundle) }
            assertEquals(vector.get("error").asText(), failure.reason.name, vector.get("id").asText())
        }
    }
}

class Icu4jMessageFormatterAdapterContractTest : MessageFormatterPortContractTest() {
    override fun createFormatter(): MessageFormatterPort = Icu4jMessageFormatterAdapter()
}
