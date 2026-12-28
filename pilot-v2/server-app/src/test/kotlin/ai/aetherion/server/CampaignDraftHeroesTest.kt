package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal abstract class CampaignDraftHeroesFixture : CampaignRuntimeFixture() {
    protected val contexts = mutableListOf<JsonNode>()
    protected var invalidProposal = false
    override val gm = StoryPort { role, context ->
        require(role == StoryRole.ARCHITECT)
        contexts.add(trialJson.readTree(context))
        if (invalidProposal) {
            "{}"
        } else {
            trialJson.writeValueAsString(
                Setting("Место ${contexts.size}", "Дина", "Ночлег", "Полдень", "Ключ", "Туман"),
            )
        }
    }
}

internal class CampaignDraftHeroesTest : CampaignDraftHeroesFixture() {
    @Test
    fun `recast undo and acceptance survive reopen and complete history replay`() {
        who = "p2"
        val original = group.copy(starter = who)
        send(CampaignVerb.CREATE, original)
        val before = savedHeroes()
        val heroes = recastHeroes(original)
        val edit = cmd(CampaignVerb.EDIT, mapOf("premise" to "Город облаков", "heroes" to heroes))
        val edited = send(CampaignVerb.EDIT, mapOf("premise" to "Город облаков", "heroes" to heroes))
        assertEquals(edited, run(edit))
        assertEquals(2, contexts.size)
        assertEquals(trialJson.valueToTree<JsonNode>(heroes), contexts.last()["heroes"])
        assertEquals(trialJson.valueToTree<JsonNode>(original), contexts.last()["editingDraft"]["group"])
        assertEquals(edited, run())
        assertEquals(heroes, savedHeroes().base.story.group.heroes)
        send(CampaignVerb.UNDO)
        assertEquals(before.base.story, savedHeroes().base.story)
        send(CampaignVerb.EDIT, mapOf("premise" to "Город облаков", "heroes" to heroes))
        send(CampaignVerb.ACCEPT)
        val accepted = savedHeroes()
        assertEquals(CampaignPhase.PLAY, accepted.base.phase)
        assertEquals(who, accepted.base.active)
        assertEquals(original.starter, accepted.base.story.group.starter)
        assertEquals(heroes, accepted.base.story.group.heroes)
        assertTrue(accepted.base.previous.isEmpty())
        assertEquals(accepted, CampaignChronicle.restore(heroHistory()))
        val objects = heroHistory().last().objects.filter { it.kind == "HERO" }
        assertEquals(heroes.map { "hero:${it.seat}" }, objects.map { it.key })
        assertEquals(heroes.map { "class:${it.basis}" }, objects.map { it.basis })
        assertTrue(objects.all { it.parent == "world" && it.state != null })
    }

    @Test
    fun `one through four seats retain their identities and save format`() {
        for (count in 1..4) {
            val id = CampaignId("recast$count")
            val company = Company("p$count", "Мир $count", draft(count).heroes)
            fun dispatch(version: Long, verb: CampaignVerb, input: Any) = run(
                CampaignCommand(version.toString().padStart(32, '0'), version, company.starter, verb, trialJson.valueToTree(input)),
                id,
            )
            dispatch(0, CampaignVerb.CREATE, company)
            val heroes = recastHeroes(company)
            dispatch(1, CampaignVerb.EDIT, mapOf("premise" to company.premise, "heroes" to heroes))
            dispatch(2, CampaignVerb.ACCEPT, emptyMap<String, String>())
            val state = savedHeroes(id)
            assertEquals(heroes, state.base.story.group.heroes)
            assertEquals(company.starter, state.base.active)
            useStore {
                val save = requireNotNull(it.load(id))
                assertEquals("campaign-v5", save.engineVersion)
                assertEquals(1, save.saveSchemaVersion)
                assertEquals(state, CampaignChronicle.restore(it.history(id, 0, 3)))
            }
        }
    }

    @Test
    fun `malformed recasts reject atomically before calling the architect`() {
        send(CampaignVerb.CREATE, group)
        val before = savedHeroes()
        val history = heroHistory()
        for (input in invalidRecasts(group)) {
            assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.EDIT, input)) }
            assertEquals(before, savedHeroes())
            assertEquals(history, heroHistory())
            assertEquals(1, contexts.size)
        }
    }

    @Test
    fun `failed architect recast leaves the current heroes world and history intact`() {
        send(CampaignVerb.CREATE, group)
        val before = savedHeroes()
        val history = heroHistory()
        invalidProposal = true
        assertThrows(StorageFailure.Unavailable::class.java) {
            run(cmd(CampaignVerb.EDIT, mapOf("premise" to "Иной мир", "heroes" to recastHeroes(group))))
        }
        assertEquals(3, contexts.size)
        assertEquals(before, savedHeroes())
        assertEquals(history, heroHistory())
    }
}

internal class CampaignRejectedHeroesTest : CampaignDraftHeroesFixture() {
    @Test
    fun `rejected concept can be recast before play without reviving the old world`() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.REJECT)
        val heroes = recastHeroes(group)
        val terms = WorldTerms("RU", mapOf("ARCANA" to "Лунная грамота"))
        val input = mapOf("premise" to "Город под луной", "heroes" to heroes, "worldTerms" to terms)
        send(CampaignVerb.EDIT, input)
        assertFalse(contexts.last().has("editingDraft"))
        val revised = savedHeroes()
        assertEquals(heroes, revised.base.story.group.heroes)
        assertEquals(terms, revised.base.story.group.worldTerms)
        assertEquals(CampaignPhase.DRAFT, revised.base.phase)
        assertTrue(revised.base.previous.isEmpty())
        assertEquals(revised, CampaignChronicle.restore(heroHistory()))
    }

    @Test
    fun `legacy edits retain heroes after rejection and accepted parties cannot be recast`() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.EDIT, mapOf("premise" to "Первая правка"))
        assertEquals(group.heroes, savedHeroes().base.story.group.heroes)
        send(CampaignVerb.REJECT)
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.EDIT, mapOf("premise" to "Правка", "heroes" to recastHeroes(group).reversed())))
        }
        send(CampaignVerb.EDIT, mapOf("premise" to "Новый замысел"))
        assertFalse(contexts.last().has("editingDraft"))
        assertEquals(group.heroes, savedHeroes().base.story.group.heroes)
        send(CampaignVerb.ACCEPT)
        val calls = contexts.size
        for (input in listOf(mapOf("premise" to "Правка"), mapOf("premise" to "Правка", "heroes" to recastHeroes(group)))) {
            assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.EDIT, input)) }
        }
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        who = "p2"
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.EDIT, mapOf("premise" to "Правка", "heroes" to recastHeroes(group))))
        }
        assertEquals(calls, contexts.size)
    }
}

private fun recastHeroes(group: Company) = group.heroes.mapIndexed { index, hero ->
    hero.copy(character = "Странник ${index + 1}", basis = ClassBasis.WIZARD, skin = if (index == 0) "Звездочёт" else null)
}

private fun CampaignRuntimeFixture.savedHeroes(id: CampaignId = base): CampaignSessionV2 {
    var state: CampaignSessionV2? = null
    useStore { state = CampaignDelta.decodeCurrent(requireNotNull(it.load(id)).payload) }
    return requireNotNull(state)
}

private fun CampaignRuntimeFixture.heroHistory(): List<CampaignEvent> {
    var events = emptyList<CampaignEvent>()
    useStore { events = it.history(base, 0, Long.MAX_VALUE) }
    return events
}

private fun invalidRecasts(group: Company): List<Any> {
    val heroes = recastHeroes(group).map {
        mapOf("seat" to it.seat, "character" to it.character, "basis" to it.basis.name, "skin" to it.skin)
    }
    val first = heroes.first()
    val malformed = listOf(
        first - "skin", first + ("extra" to "forbidden"), first + ("seat" to "p4"), first + ("seat" to 1),
        first + ("character" to null), first + ("character" to " "), first + ("character" to "x".repeat(61)),
        first + ("character" to "Name\nInjected"), first + ("basis" to "UNKNOWN"), first + ("basis" to 0),
        first + ("skin" to true), first + ("skin" to " "), first + ("skin" to "x".repeat(81)),
    ).map { listOf(it) + heroes.drop(1) }
    val rosters: List<Any?> = listOf(
        null,
        "heroes",
        emptyList<Any>(),
        heroes + first,
        heroes.reversed(),
        listOf(first, first),
    ) + malformed
    return rosters.map { mapOf("premise" to "Правка", "heroes" to it) } + listOf(
        mapOf("premise" to "Правка", "heroes" to heroes, "starter" to "p2"),
        mapOf("premise" to null, "heroes" to heroes),
        mapOf("heroes" to heroes),
    )
}
