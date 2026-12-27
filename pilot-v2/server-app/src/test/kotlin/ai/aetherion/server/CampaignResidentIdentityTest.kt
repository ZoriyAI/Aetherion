package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignResidentIdentityTest : LocalRoadFixture() {
    private val draftReplies = ArrayDeque<String>()
    private val localReplies = ArrayDeque<String>()
    private val draftContexts = mutableListOf<String>()
    private val localContexts = mutableListOf<String>()
    override val gm = StoryPort { role, context ->
        when {
            role == StoryRole.ARCHITECT && trialJson.readTree(context).path("localPassage").asBoolean() -> {
                localContexts += context
                localReplies.removeFirst()
            }
            role == StoryRole.ARCHITECT && draftReplies.isNotEmpty() -> {
                draftContexts += context
                draftReplies.removeFirst()
            }
            else -> {
                if (role == StoryRole.ARCHITECT) draftContexts += context
                super.gm.propose(role, context)
            }
        }
    }

    @Test
    fun newDraftRejectsHeroNamesInEveryResidentSlotAfterNormalization() {
        val company = group.copy(heroes = listOf(group.heroes.first().copy(character = "Élan Vale")))
        for (field in listOf("person", "secondPerson", "thirdPerson")) {
            for (name in listOf("Élan Vale", "  éLAN    VALE  ", "E\u0301lan Vale")) {
                val invalid = world().put(field, name).toString()
                val failure = assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(company, invalid) }
                assertEquals("RESIDENT_IS_HERO", failure.reason, "$field: $name")
            }
        }
        assertEquals("Яра", parseCampaignDraft(company, world().toString()).base.story.world.person)
    }

    @Test
    fun newDistrictUsesTheSameIdentityBoundaryForEveryResidentSlot() {
        val company = group.copy(heroes = listOf(group.heroes.first().copy(character = "Élan Vale")))
        val current = Setting("Мост", "Дина", "Ночлег", "Тихо.", "Найти ключ", "Починить часы")
        for (field in listOf("person", "secondPerson", "thirdPerson")) {
            val invalid = district().put(field, " e\u0301LAN   VALE ").toString()
            val failure = assertThrows(InvalidCampaignDraft::class.java) { parseDistrict(company, current, invalid) }
            assertEquals("RESIDENT_IS_HERO", failure.reason, field)
        }
        assertEquals("Яра", parseDistrict(company, current, district().toString()).district.person)
    }

    @Test
    fun campaignDraftCorrectsOnceWithoutDiscardingTheOriginalCompany() {
        val hero = group.heroes.last().character
        draftReplies += world().put("thirdPerson", hero.lowercase()).toString()
        draftReplies += world().toString()
        val state = campaignDraft(group, gm)
        assertEquals(group, state.base.story.group)
        assertEquals("Яра", state.base.story.world.person)
        assertEquals(2, draftContexts.size)
        val original = trialJson.readTree(draftContexts.first()) as ObjectNode
        val corrected = trialJson.readTree(draftContexts.last())
        assertEquals(original.put("validationError", "RESIDENT_IS_HERO"), corrected)
    }

    @Test
    fun twoInvalidDraftsLeaveNoSaveHistoryIdentityOrReceiptAndSameCreateCanRetry() {
        val command = cmd(CampaignVerb.CREATE, group)
        val before = snapshot()
        repeat(2) { draftReplies += world().put("person", group.heroes.first().character).toString() }
        assertThrows(StorageFailure.Unavailable::class.java) { run(command) }
        assertEquals(before, snapshot())
        assertNull(before.first())
        assertEquals(2, draftContexts.size)
        draftReplies += world().toString()
        val accepted = run(command)
        val committed = snapshot()
        assertEquals(accepted, run(command))
        assertEquals(committed, snapshot())
        assertEquals(3, draftContexts.size)
    }

    @Test
    fun localWalkIncludesAllHeroNamesAndRejectsTwoCollisionsBeforeAnyMutation() {
        assemble(2)
        val before = saved()
        val names = before.base.story.group.heroes.map { it.character }
        repeat(2) { localReplies += district().put("secondPerson", names.last().lowercase()).toString() }
        assertThrows(StorageFailure.Unavailable::class.java) { depart() }
        assertEquals(before, saved())
        assertEquals(2, localContexts.size)
        localContexts.forEach { context ->
            assertEquals(
                trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(names),
                trialJson.readTree(context).path("heroNames"),
            )
        }
        val first = trialJson.readTree(localContexts.first()) as ObjectNode
        assertEquals(first.put("validationError", "RESIDENT_IS_HERO"), trialJson.readTree(localContexts.last()))
        localReplies += district().put("thirdPerson", names.first()).toString()
        localReplies += district().toString()
        depart()
        assertEquals(4, localContexts.size)
        assertEquals(before.minute, saved().minute)
        assertEquals(before.base.story, saved().base.story)
    }

    private fun snapshot(): List<Any?> {
        var result = emptyList<Any?>()
        useStore { result = listOf(it.load(base), it.gameId(base), it.history(base, 0L, Long.MAX_VALUE)) }
        return result
    }
}

private fun world(): ObjectNode = trialJson.valueToTree<ObjectNode>(
    Setting("Звёздная башня", "Яра", "Найти линзу", "Затвор открыт.", "Починить купол", "Сверить карту"),
).put("secondPerson", "Ива").put("secondNeed", "Вернуть книгу")
    .put("thirdPerson", "Лада").put("thirdNeed", "Найти письмо")

private fun district(): ObjectNode = trialJson.createObjectNode()
    .put("place", "Сад линз").put("person", "Яра").put("need", "Найти линзу")
    .put("opening", "Затвор открыт.").put("feet", "600")
    .put("secondPerson", "Ива").put("secondNeed", "Вернуть книгу")
    .put("thirdPerson", "Лада").put("thirdNeed", "Найти письмо")
