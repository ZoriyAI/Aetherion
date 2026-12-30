package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class SpeciesCampaignTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<Pair<StoryRole, JsonNode>>()
    override val gm = StoryPort { role, context ->
        contexts.add(role to trialJson.readTree(context))
        super.gm.propose(role, context)
    }

    @Test
    fun `typed choices survive reopened operation replay edit undo accepted history and gm context`() {
        val heroes = group.heroes.mapIndexed { index, hero ->
            if (index == 0) {
                hero.copy(species = HeroSpecies.ELF, elvenLineage = ElvenLineage.DROW, heritage = "Народ островов")
            } else {
                hero.copy(species = HeroSpecies.AASIMAR, heritage = "Народ островов")
            }
        }
        val company = speciesCompany(heroes)
        val create = cmd(CampaignVerb.CREATE, company)
        val created = send(CampaignVerb.CREATE, company)
        assertEquals(created, run(create))
        assertEquals(company, saved().base.story.group)
        assertEquals(1, contexts.size)
        send(CampaignVerb.EDIT, mapOf("premise" to "Новая земля"))
        assertEquals(heroes, saved().base.story.group.heroes)
        assertEquals(company.worldTerms?.species, saved().base.story.group.worldTerms?.species)
        val updatedTerms = speciesTerms("Жители")
        val updatedHeroes = heroes.map { it.copy(species = HeroSpecies.GOLIATH, elvenLineage = null) }
        send(CampaignVerb.EDIT, mapOf("premise" to "Новая земля", "heroes" to updatedHeroes, "worldTerms" to updatedTerms))
        assertEquals(updatedHeroes, saved().base.story.group.heroes)
        assertEquals(updatedTerms, saved().base.story.group.worldTerms)
        assertEquals("GOLIATH", contexts.last().second.at("/heroes/0/species").asText())
        assertFalse(contexts.last().second.at("/heroes/0").has("elvenLineage"))
        send(CampaignVerb.UNDO)
        assertEquals(heroes, saved().base.story.group.heroes)
        send(CampaignVerb.ACCEPT)
        val accepted = saved()
        useStore { assertEquals(accepted, CampaignChronicle.restore(it.history(base, 0, revision))) }
        assertGmIdentity(heroes)
    }

    @Test
    fun `typed species survives absent and cleared presentation through reopened edits and undo`() {
        val heroes = group.heroes.map { it.copy(species = HeroSpecies.ELF, elvenLineage = ElvenLineage.WOOD) }
        val company = Company("p1", "Мир островов", heroes)
        val create = cmd(CampaignVerb.CREATE, company)
        val created = send(CampaignVerb.CREATE, company)
        assertEquals(created, run(create))
        assertEquals(company, saved().base.story.group)
        send(CampaignVerb.EDIT, mapOf("premise" to "Другой мир", "worldTerms" to speciesTerms()))
        assertEquals(heroes, saved().base.story.group.heroes)
        send(CampaignVerb.EDIT, mapOf("premise" to "Другой мир", "worldTerms" to null))
        assertNull(saved().base.story.group.worldTerms)
        assertEquals(heroes, saved().base.story.group.heroes)
        send(CampaignVerb.UNDO)
        assertEquals(speciesTerms(), saved().base.story.group.worldTerms)
        assertEquals(heroes, saved().base.story.group.heroes)
        send(CampaignVerb.ACCEPT)
        val accepted = saved()
        useStore { assertEquals(accepted, CampaignChronicle.restore(it.history(base, 0, revision))) }
    }

    @Test
    fun `present incomplete species presentation still fails atomically before model calls`() {
        val company = Company("p1", "Мир островов", group.heroes.map { it.copy(species = HeroSpecies.HUMAN) })
        val invalid = trialJson.valueToTree<ObjectNode>(company)
        invalid.set<JsonNode>("worldTerms", trialJson.valueToTree(speciesTerms()))
        (invalid.path("worldTerms").path("species") as ObjectNode).remove("AASIMAR")
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CREATE, invalid)) }
        useStore { assertNull(it.load(base)) }
        assertTrue(contexts.isEmpty())
        send(CampaignVerb.CREATE, company)
        val before = saved()
        val count = contexts.size
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.EDIT, mapOf("premise" to "Другой мир", "worldTerms" to invalid["worldTerms"])))
        }
        assertEquals(before, saved())
        assertEquals(count, contexts.size)
    }

    @Test
    fun `goliath duel refuses wrong base speed before dice and replays only typed speed`() {
        send(CampaignVerb.CREATE, Company("p1", "Мир островов", group.heroes.map { it.copy(species = HeroSpecies.GOLIATH) }))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, sheet)
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONFIRM, mapOf("speed" to 30))) }
        assertEquals(before, saved())
        assertTrue(faces.isEmpty())
        faces.addAll(listOf(19, 1))
        val command = cmd(CampaignVerb.CONFIRM, mapOf("speed" to 35))
        val started = send(CampaignVerb.CONFIRM, mapOf("speed" to 35))
        assertEquals(started, run(command))
        assertEquals(started, run())
        val current = saved()
        val log = requireNotNull(current.battle)
        assertEquals(35, log.speed)
        withEngine { engine ->
            assertThrows(IllegalArgumentException::class.java) { current.copy(battle = log.copy(speed = 30)).encounter(engine) }
        }
        assertTrue(faces.isEmpty())
    }

    private fun assertGmIdentity(heroes: List<TrialHero>) {
        reply = "ANSWER"
        send(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine("p1", MoveKind.QUESTION, null, "Что у воды?")))
        val context = contexts.last { it.first == StoryRole.GM }.second
        assertEquals("ELF", context.at("/group/heroes/0/species").asText())
        assertEquals("DROW", context.at("/group/heroes/0/elvenLineage").asText())
        assertEquals(HeroSpecies.entries.size, context.at("/group/worldTerms/species").size())
        assertEquals(heroes, saved().base.story.group.heroes)
    }

    private fun saved(): CampaignSessionV2 {
        var current: CampaignSessionV2? = null
        useStore { current = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(current)
    }
}

internal class SpeciesPartyCampaignTest : CampaignPartyFixture() {
    @Test
    fun `group opener and second player use their own species speed through restart and replay`() {
        prepareSpeciesParty()
        say("Вызываю Дину на поединок")
        val before = saved()
        val opponents = listOf("resident:opening")
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.CONFIRM, mapOf("speed" to 35, "opponents" to opponents)))
        }
        assertEquals(before, saved())
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30, "opponents" to opponents))
        reveal("p2")
        val invitation = saved()
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.CONFIRM, mapOf("join" to true, "speed" to 30)))
        }
        assertEquals(invitation, saved())
        assertTrue(faces.isEmpty())
        faces.addAll(listOf(19, 15, 1))
        val command = cmd(CampaignVerb.CONFIRM, mapOf("join" to true, "speed" to 35))
        val joined = send(CampaignVerb.CONFIRM, mapOf("join" to true, "speed" to 35))
        assertEquals(joined, run(command))
        assertEquals(joined, run())
        val current = saved()
        val log = requireNotNull(current.party)
        assertEquals(mapOf("p1" to 30, "p2" to 35), log.challenge.heroes.associate { it.initial.hero to it.speed })
        val wrong = log.challenge.copy(heroes = log.challenge.heroes.map { if (it.initial.hero == "p2") it.copy(speed = 30) else it })
        withEngine { engine ->
            assertThrows(IllegalArgumentException::class.java) { engine.group.resume(current, log.copy(challenge = wrong)) }
        }
        assertTrue(faces.isEmpty())
    }

    private fun prepareSpeciesParty() {
        val members = group.heroes.mapIndexed { index, hero ->
            if (index == 0) {
                hero.copy(species = HeroSpecies.HUMAN)
            } else {
                hero.copy(species = HeroSpecies.ELF, elvenLineage = ElvenLineage.WOOD)
            }
        }
        send(CampaignVerb.CREATE, Company("p1", "Мир островов", members))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, sheet)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, sheet)
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
    }
}

private fun withEngine(block: (CampaignBattle) -> Unit) {
    val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
        block(CampaignBattle(catalog, DicePort { error("Replay must use recorded dice") }))
    }
}
