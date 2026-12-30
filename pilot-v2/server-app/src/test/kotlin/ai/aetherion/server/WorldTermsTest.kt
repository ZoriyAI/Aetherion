package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class WorldTermsTest {
    private val hero = TrialHero("p1", "Элиан", ClassBasis.WIZARD, null)
    private val group = Company("p1", "Острова тумана", listOf(hero))

    @Test
    fun `legacy company JSON remains unchanged and strict missing fields still fail`() {
        val old = """{"starter":"p1","premise":"Острова тумана","heroes": [""" +
            """{"seat":"p1","character":"Элиан","basis":"WIZARD","skin":null}]}"""
        assertEquals(trialJson.readTree(old), trialJson.valueToTree<JsonNode>(group))
        assertEquals(group, trialJson.readValue(old, Company::class.java))
        assertFalse(trialJson.valueToTree<JsonNode>(group).has("worldTerms"))
        assertThrows(IllegalArgumentException::class.java) {
            trialJson.readValue("""{"starter":"p1","premise":"Мир"}""", Company::class.java)
        }
        assertThrows(IllegalArgumentException::class.java) {
            trialJson.readValue(old.dropLast(1) + """, "extra":"x"}""", Company::class.java)
        }
    }

    @Test
    fun `allowlist is closed and accepts all agreed stable identities`() {
        assertEquals(103, WorldTermKeys.allowed.size)
        assertTrue(WorldTermKeys.allowed.containsAll(listOf("RAGE", "RECKLESS_ATTACK", "MARTIAL_ARTS", "FLURRY_OF_BLOWS")))
        assertEquals(listOf("RAGE"), featureKeys(ClassBasis.BARBARIAN))
        assertTrue(featureKeys(ClassBasis.MONK).isEmpty())
        assertThrows(IllegalArgumentException::class.java) {
            readFeatureNames(trialJson.valueToTree(mapOf("MARTIAL_ARTS" to "Ритм ветра")), ClassBasis.MONK)
        }
        assertEquals(38, WorldTermKeys.allowed.count { it.startsWith("weapon:") })
        assertTrue(WorldTermKeys.allowed.containsAll(listOf("spell:hellish-rebuke", "spell:ray-of-frost", "spell:shocking-grasp")))
        assertEquals(10, WorldTermKeys.allowed.count { it.startsWith("spell:") })
        val names = WorldTermKeys.allowed.associateWith { "Имя мира" }
        val terms = WorldTerms("RU", names)
        assertEquals(terms, readWorldTerms(trialJson.valueToTree(terms)))
        val english = WorldTerms("EN", mapOf("ARCANA" to "Witch's Lore"))
        assertEquals(english, readWorldTerms(trialJson.valueToTree(english)))
        WorldTerms("RU", mapOf("classWIZARD" to "Волхв", "shield" to "Щит-оберег", "SAGE" to "Хранитель’Знаний"))
        assertNull(readWorldTerms(null))
    }

    @Test
    fun `labels reject unknown keys numbers controls markup URLs and oversized values`() {
        val values: List<Any?> = listOf(
            "", " ", "x".repeat(61), "Урон 99", "12", "d20", "https://site.test", "www.site.test", "<b>Имя</b>",
            "[Имя](site)", "Имя\nстрока", "Имя\u200B", "Имя/Другое", "Имя: эффект", 42, true, null,
        )
        for (value in values) {
            assertThrows(IllegalArgumentException::class.java) {
                readWorldTerms(trialJson.valueToTree(mapOf("locale" to "RU", "names" to mapOf("ARCANA" to value))))
            }
        }
        for (key in listOf("unknown", "classGOD", "armor:plate-armor", "hp", "damage", "starter")) {
            assertThrows(IllegalArgumentException::class.java) { WorldTerms("RU", mapOf(key to "Имя")) }
        }
        assertThrows(IllegalArgumentException::class.java) { WorldTerms("FR", mapOf("ARCANA" to "Nom")) }
        assertThrows(IllegalArgumentException::class.java) {
            readWorldTerms(trialJson.valueToTree(mapOf("locale" to "RU", "names" to emptyMap<String, String>(), "extra" to "Имя")))
        }
    }

    @Test
    fun `a localized table retains its language even without matching aliases`() {
        val line = HeroLine("p1", MoveKind.FREE, null, "Слушаю плеск воды.")
        for (names in listOf(emptyMap(), mapOf("classDRUID" to "Чужое имя"))) {
            val company = group.copy(worldTerms = WorldTerms("RU", names))
            for (projected in listOf(company.narrationGroup(line), company.architectGroup())) {
                assertEquals(WorldTerms("RU", emptyMap()), projected.worldTerms)
            }
        }
        assertNull(group.narrationGroup(line).worldTerms)
    }

    @Test
    fun `narration and architect receive bounded relevant labels without mutating the dictionary`() {
        val terms = WorldTerms("RU", WorldTermKeys.allowed.associateWith { "Иное имя" })
        val company = group.copy(worldTerms = terms)
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Расскажи про Иное имя")
        val context = trialJson.readTree(Evening(company, termsWorld(), emptyList()).context(line))
        assertTrue(context["group"]["worldTerms"]["names"].size() <= 8)
        val quiet = company.narrationGroup(line.copy(words = "Что видно вокруг?"))
        assertEquals(setOf("classWIZARD"), quiet.worldTerms?.names?.keys)
        assertTrue(requireNotNull(company.architectGroup().worldTerms).names.size <= 16)
        assertEquals(terms.names, company.worldTerms?.names)
        assertEquals(103, company.worldTerms?.names?.size)
        assertEquals(group, group.narrationGroup(line))
    }
}

internal class WorldTermsCampaignTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        require(role == StoryRole.ARCHITECT)
        contexts.add(trialJson.readTree(context))
        trialJson.writeValueAsString(termsWorld())
    }

    @Test
    fun `create edit undo clear accept and history preserve world terms with the roster`() {
        val original = group.copy(worldTerms = WorldTerms("RU", mapOf("ARCANA" to "Ведовство")))
        assertEquals(original, send(CampaignVerb.CREATE, original)["company"])
        send(CampaignVerb.EDIT, mapOf("premise" to "Мир мостов"))
        assertEquals(original.worldTerms, savedTerms().base.story.group.worldTerms)
        val heroes = group.heroes.map { it.copy(basis = ClassBasis.WIZARD) }
        val terms = WorldTerms("RU", mapOf("classWIZARD" to "Волхв", "spell:poison-spray" to "Дыхание Нави"))
        send(CampaignVerb.EDIT, mapOf("premise" to "Мир мостов", "heroes" to heroes, "worldTerms" to terms))
        assertEquals(terms, savedTerms().base.story.group.worldTerms)
        assertEquals(heroes, savedTerms().base.story.group.heroes)
        assertEquals(terms, trialJson.treeToValue(contexts.last()["worldTerms"], WorldTerms::class.java))
        assertFalse(contexts.last()["editingDraft"]["group"].has("worldTerms"))
        send(CampaignVerb.UNDO)
        assertEquals(original.worldTerms, savedTerms().base.story.group.worldTerms)
        assertEquals(group.heroes, savedTerms().base.story.group.heroes)
        send(CampaignVerb.EDIT, mapOf("premise" to "Мир мостов", "worldTerms" to null))
        assertNull(savedTerms().base.story.group.worldTerms)
        assertFalse(trialJson.valueToTree<JsonNode>(run()["company"]).has("worldTerms"))
        send(CampaignVerb.UNDO)
        send(CampaignVerb.ACCEPT)
        val accepted = savedTerms()
        useStore { assertEquals(accepted, CampaignChronicle.restore(it.history(base, 0, revision))) }
    }

    @Test
    fun `bad dictionary edit preserves exact saved state and avoids the architect`() {
        send(CampaignVerb.CREATE, group)
        val before = savedTerms()
        val invalid = mapOf("locale" to "RU", "names" to mapOf("damage" to "Урон"))
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.EDIT, mapOf("premise" to "Другой мир", "worldTerms" to invalid)))
        }
        assertEquals(before, savedTerms())
        assertEquals(1, contexts.size)
        send(CampaignVerb.EDIT, mapOf("premise" to "Другой мир"))
        send(CampaignVerb.ACCEPT)
        assertFalse(trialJson.valueToTree<JsonNode>(run()["company"]).has("worldTerms"))
    }

    private fun savedTerms(): CampaignSessionV2 {
        var result: CampaignSessionV2? = null
        useStore { result = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(result)
    }
}

private fun termsWorld() = Setting("Мост", "Дина", "Ночлег", "Полдень", "Ключ", "Туман")
