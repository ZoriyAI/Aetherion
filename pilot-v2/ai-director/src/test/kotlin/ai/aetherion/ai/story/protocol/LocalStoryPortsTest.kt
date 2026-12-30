package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class LocalStoryPortsTest {
    @Test
    fun defaultConfigurationAppliesToEveryRole() {
        val endpoints = LocalStoryEndpoints(emptyMap())
        StoryRole.entries.forEach {
            assertEquals(LocalStoryEndpoint(8080, "qwen4-local", null), endpoints.forRole(it))
        }
    }

    @Test
    fun architectOverrideRoutesOnlyArchitectAndDoesNotInheritKeyAcrossPorts() {
        val endpoints = LocalStoryEndpoints(
            mapOf(
                "AETHERION_AI_PORT" to "8081",
                "AETHERION_AI_MODEL" to "gm",
                "AETHERION_AI_KEY_FILE" to "/default-key",
                "AETHERION_ARCHITECT_AI_PORT" to "8082",
                "AETHERION_ARCHITECT_AI_MODEL" to "architect",
            ),
        )
        val calls = mutableListOf<Triple<LocalStoryEndpoint, StoryRole, String>>()
        val port = localStoryPort(endpoints) { endpoint ->
            StoryPort { role, context ->
                calls.add(Triple(endpoint, role, context))
                "response"
            }
        }
        assertEquals("response", port.propose(StoryRole.ARCHITECT, "world"))
        assertEquals("response", port.propose(StoryRole.GM, "scene"))
        assertEquals(LocalStoryEndpoint(8082, "architect", null), calls[0].first)
        assertEquals(Triple(LocalStoryEndpoint(8082, "architect", null), StoryRole.ARCHITECT, "world"), calls[0])
        assertEquals(Triple(LocalStoryEndpoint(8081, "gm", "/default-key"), StoryRole.GM, "scene"), calls[1])
        StoryRole.entries.filter { it != StoryRole.ARCHITECT }.forEach {
            assertEquals(LocalStoryEndpoint(8081, "gm", "/default-key"), endpoints.forRole(it))
        }
    }

    @Test
    fun partialOverridesInheritOnlyApplicableDefaults() {
        val defaults = mapOf(
            "AETHERION_AI_PORT" to "8081",
            "AETHERION_AI_MODEL" to "gm",
            "AETHERION_AI_KEY_FILE" to "/default-key",
        )
        val modelOnly = LocalStoryEndpoints(defaults + ("AETHERION_ARCHITECT_AI_MODEL" to "architect"))
        assertEquals(LocalStoryEndpoint(8081, "architect", "/default-key"), modelOnly.forRole(StoryRole.ARCHITECT))
        val portOnly = LocalStoryEndpoints(defaults + ("AETHERION_ARCHITECT_AI_PORT" to "8082"))
        assertEquals(LocalStoryEndpoint(8082, "gm", null), portOnly.forRole(StoryRole.ARCHITECT))
        val explicitKey = LocalStoryEndpoints(
            defaults + mapOf("AETHERION_ARCHITECT_AI_PORT" to "8082", "AETHERION_ARCHITECT_AI_KEY_FILE" to "/architect-key"),
        )
        assertEquals(LocalStoryEndpoint(8082, "gm", "/architect-key"), explicitKey.forRole(StoryRole.ARCHITECT))
        assertNull(LocalStoryEndpoints(emptyMap()).forRole(StoryRole.GM).keyFile)
    }
}
