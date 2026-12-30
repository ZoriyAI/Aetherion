package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class ActorRuntimeJsonTest {
    private val state = ActorRuntimeState.fresh(characterInput(ClassBasis.WIZARD).build(hero(ClassBasis.WIZARD)))

    @Test
    fun strictRuntimeJsonRejectsMissingUnknownDuplicateAndCoercedResourceValues() {
        val encoded = trialJson.writeValueAsString(state)
        val missing = trialJson.readTree(encoded) as ObjectNode
        missing.remove("currentHp")
        rejects(missing.toString())
        rejects(encoded.dropLast(1) + ",\"unexpected\":1}")
        rejects(encoded.dropLast(1) + ",\"currentHp\":1}")
        rejects(encoded + " {}")
        rejects(encoded.replace("\"currentHp\":" + state.currentHp, "\"currentHp\":null"))
        rejects(encoded.replace("\"currentHp\":" + state.currentHp, "\"currentHp\":\"1\""))
        rejects(encoded.replace("\"currentHp\":" + state.currentHp, "\"currentHp\":1.5"))
    }

    @Test
    fun invalidSlotsAndDeathTrackFailAtThePersistenceBoundary() {
        val encoded = trialJson.writeValueAsString(state)
        rejects(encoded.replace("\"used\":0", "\"used\":3"))
        rejects(encoded.replace("\"shortRestRecovery\":0", "\"shortRestRecovery\":3"))
        rejects(encoded.replace("\"successes\":0", "\"successes\":3"))
        rejects(encoded.replace("\"concentration\":null", "\"concentration\":\"\""))
        rejects(encoded.replace("\"lastLongRest\":null", "\"lastLongRest\":-1"))
    }

    private fun rejects(encoded: String) {
        assertThrows(Exception::class.java) { trialJson.readValue(encoded, ActorRuntimeState::class.java) }
    }
}
