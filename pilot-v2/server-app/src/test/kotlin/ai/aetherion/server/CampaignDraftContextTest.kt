package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignDraftContextTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        require(role == StoryRole.ARCHITECT)
        contexts.add(trialJson.readTree(context))
        trialJson.writeValueAsString(Setting("Место ${contexts.size}", "Дина", "Ночлег", "Полдень", "Ключ", "Туман"))
    }

    @Test
    fun `editing after reopen sees only the active draft and undo removes the abandoned version from context`() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.EDIT, mapOf("premise" to "Новый замысел"))
        assertEquals(group.premise, contexts.last()["editingDraft"]["group"]["premise"].textValue())
        assertEquals("Место 1", contexts.last()["editingDraft"]["world"]["place"].textValue())
        send(CampaignVerb.UNDO)
        send(CampaignVerb.EDIT, mapOf("premise" to "Третий замысел"))
        val context = contexts.last()
        assertEquals("Третий замысел", context["premise"].textValue())
        assertEquals("Место 1", context["editingDraft"]["world"]["place"].textValue())
        assertFalse(context.toString().contains("Место 2") || context.toString().contains("Новый замысел"))
        assertFalse(context["editingDraft"].has("previous"))
        assertTrue(context["editingDraft"]["people"].isArray)
    }

    @Test
    fun `editing a rejected draft starts from the new premise without rejected scaffold`() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.REJECT)
        send(CampaignVerb.EDIT, mapOf("premise" to "Иной замысел"))
        val context = contexts.last()
        assertEquals("Иной замысел", context["premise"].textValue())
        assertFalse(context.has("editingDraft"))
        assertFalse(context.toString().contains("Место 1"))
        assertEquals(2, contexts.size)
    }
}
