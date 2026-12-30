package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.math.BigInteger

internal class WorldLoreTest {
    @Test
    fun `missing lore preserves the exact old world terms wire format`() {
        val legacy = """{"locale":"RU","names":{"classWIZARD":"Волхв"}}"""
        val terms = trialJson.readValue(legacy, WorldTerms::class.java)
        assertNull(terms.lore)
        assertEquals(legacy, trialJson.writeValueAsString(terms))
        assertEquals(terms, readWorldTerms(trialJson.readTree(legacy)))
        assertFalse(trialJson.valueToTree<JsonNode>(terms).has("lore"))
    }

    @Test
    fun `all twelve typed class identities and both locales survive strict readback`() {
        val lore = ClassBasis.entries.associateWith { loreEntry() }
        for (locale in listOf("RU", "EN")) {
            val terms = WorldTerms(locale, lore.keys.associate { "class${it.name}" to "Волхв" }, lore)
            val node = trialJson.valueToTree<JsonNode>(terms)
            assertEquals(ClassBasis.entries.map { it.name }.toSet(), node["lore"].fieldNames().asSequence().toSet())
            assertEquals(terms, readWorldTerms(node))
            assertEquals(terms, trialJson.treeToValue(node, WorldTerms::class.java))
        }
        val boundary = loreEntry().copy(pageId = Int.MAX_VALUE)
        assertEquals(boundary, requireNotNull(readWorldTerms(loreNode(boundary))).lore?.get(ClassBasis.WIZARD))
    }

    @Test
    fun `lore requires a nonempty closed object and exact existing class names`() {
        for (invalid in listOf(null, emptyMap<String, Any>(), emptyList<Any>(), "WIZARD", 1, true)) {
            val node = loreNode()
            node.set<JsonNode>("lore", trialJson.valueToTree(invalid))
            assertInvalid(node)
        }
        for (key in listOf("wizard", "classWIZARD", "GOD", "", "WIZARD ")) {
            val node = loreNode()
            node.set<JsonNode>("lore", trialJson.valueToTree(mapOf(key to loreEntry())))
            assertInvalid(node)
        }
        val missingName = loreNode()
        missingName.set<JsonNode>("names", trialJson.createObjectNode())
        assertInvalid(missingName)
        val conflictingName = loreNode()
        (conflictingName["names"] as ObjectNode).put("classWIZARD", "Мудрец")
        assertInvalid(conflictingName)
    }

    @Test
    fun `every lore field is required and no unknown fields or coerced strings are admitted`() {
        for (field in listOf("title", "hook", "sourceTitle", "pageId")) {
            val node = loreNode()
            node.entry().remove(field)
            assertInvalid(node)
        }
        val extra = loreNode()
        extra.entry().put("url", "https://example.test")
        assertInvalid(extra)
        for (field in listOf("title", "hook", "sourceTitle")) {
            for (value in listOf(null, true, 9, emptyMap<String, String>(), emptyList<String>())) {
                val node = loreNode()
                node.entry().set<JsonNode>(field, trialJson.valueToTree(value))
                assertInvalid(node)
            }
        }
        for (value in listOf(null, 2, true, "Волхв", emptyList<String>())) {
            val node = loreNode()
            (node["lore"] as ObjectNode).set<JsonNode>("WIZARD", trialJson.valueToTree(value))
            assertInvalid(node)
        }
    }

    @Test
    fun `page identity is strictly an integer within positive signed int range`() {
        val values = listOf(null, "1", true, 0, -1, 1.0, 1.5, 2147483648L, BigInteger("999999999999999999999999999"))
        for (value in values) {
            val node = loreNode()
            node.entry().set<JsonNode>("pageId", trialJson.valueToTree(value))
            assertInvalid(node)
        }
        val decimal = trialJson.readTree(trialJson.writeValueAsString(loreNode()).replace("\"pageId\":1", "\"pageId\":1e0"))
        assertInvalid(decimal)
    }

    @Test
    fun `cultural text allows real titles but rejects controls URLs markup and excessive lengths`() {
        WorldLore("Волхв", "Герой хранит сказания предков и изучает забытые обряды.", "Баба-яга (сказка) — «Лесная гостья»", 1)
        val badText = listOf(
            "", " ", "Текст\nстрока", "Текст\rстрока", "Текст\tстрока", "Текст\u0000", "Текст\u200B",
            "Текст\u2028строка", "Текст\u2029строка", "https://ru.wikipedia.org", "www.example.test", "ftp://host/текст",
            "ru.wikipedia.org", "пример.ru", "легенда.org", "<b>Текст</b>", "[Текст](url)", "`Текст`", "{Текст}", "Текст\\nстрока",
        )
        for (value in badText) {
            assertThrows(IllegalArgumentException::class.java, { loreEntry().copy(title = value) }, "title=$value")
            assertThrows(IllegalArgumentException::class.java, { loreEntry().copy(hook = value) }, "hook=$value")
            assertThrows(IllegalArgumentException::class.java, { loreEntry().copy(sourceTitle = value) }, "sourceTitle=$value")
        }
        loreEntry().copy(title = "Я".repeat(36), hook = "Я".repeat(180), sourceTitle = "Я".repeat(85))
        assertThrows(IllegalArgumentException::class.java) { loreEntry().copy(title = "Я".repeat(37)) }
        assertThrows(IllegalArgumentException::class.java) { loreEntry().copy(hook = "Я".repeat(181)) }
        assertThrows(IllegalArgumentException::class.java) { loreEntry().copy(sourceTitle = "Я".repeat(86)) }
    }

    private fun assertInvalid(node: JsonNode) {
        assertThrows(IllegalArgumentException::class.java) { readWorldTerms(node) }
        assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(node, WorldTerms::class.java) }
    }
}

internal class WorldLoreContextTest {
    @Test
    fun `narration keeps the active class beyond eight earlier matches and excludes other lore`() {
        val terms = worldLoreTerms()
        val company = loreCompany(terms)
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Расскажи про Иное имя, Волхв и Сказитель")
        val narrowed = requireNotNull(company.narrationGroup(line).worldTerms)
        assertEquals(8, narrowed.names.size)
        assertEquals("Волхв", narrowed.names["classWIZARD"])
        assertFalse(narrowed.names.containsKey("classBARD"))
        assertEquals(setOf(ClassBasis.WIZARD), narrowed.lore?.keys)
        assertEquals(narrowed, trialJson.treeToValue(trialJson.valueToTree(narrowed), WorldTerms::class.java))
        val second = requireNotNull(company.narrationGroup(line.copy(seat = "p2")).worldTerms)
        assertEquals(setOf(ClassBasis.BARD), second.lore?.keys)
        assertEquals(terms, company.worldTerms)
    }

    @Test
    fun `architect receives only selected classes with consistent names and omits empty lore`() {
        val company = loreCompany(worldLoreTerms())
        val narrowed = requireNotNull(company.architectGroup().worldTerms)
        assertEquals(setOf(ClassBasis.WIZARD, ClassBasis.BARD), narrowed.lore?.keys)
        assertFalse(narrowed.names.containsKey("classDRUID"))
        assertTrue(narrowed.names.size <= 16)
        assertEquals(narrowed, readWorldTerms(trialJson.valueToTree(narrowed)))
        val other = company.copy(heroes = company.heroes.map { it.copy(basis = ClassBasis.FIGHTER) })
        assertFalse(trialJson.valueToTree<JsonNode>(other.architectGroup().worldTerms).has("lore"))
        val narrated = other.narrationGroup(HeroLine("p1", MoveKind.QUESTION, null, "Иное имя"))
        assertFalse(trialJson.valueToTree<JsonNode>(narrated).path("worldTerms").has("lore"))
    }
}

internal class WorldLoreCampaignTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        require(role == StoryRole.ARCHITECT)
        contexts.add(trialJson.readTree(context))
        trialJson.writeValueAsString(Setting("Мост", "Дина", "Ночлег", "Полдень", "Ключ", "Туман"))
    }

    @Test
    fun `create edit undo accept snapshots and chronicle retain selected cultural inspiration`() {
        val company = loreCompany(worldLoreTerms())
        assertEquals(company, send(CampaignVerb.CREATE, company)["company"])
        assertEquals(setOf("WIZARD", "BARD"), contexts.last()["worldTerms"]["lore"].fieldNames().asSequence().toSet())
        assertEquals(company, savedLore().base.story.group)
        send(CampaignVerb.EDIT, mapOf("premise" to "Острова забытых песен"))
        assertEquals(company.worldTerms, savedLore().base.story.group.worldTerms)
        val originalTerms = requireNotNull(company.worldTerms)
        val revised = originalTerms.copy(
            lore = originalTerms.lore?.mapValues { (_, entry) -> entry.copy(hook = "Герой бережёт память о странствиях.") },
        )
        send(CampaignVerb.EDIT, mapOf("premise" to "Острова забытых песен", "worldTerms" to revised))
        assertEquals(revised, savedLore().base.story.group.worldTerms)
        send(CampaignVerb.UNDO)
        assertEquals(company.worldTerms, savedLore().base.story.group.worldTerms)
        send(CampaignVerb.ACCEPT)
        val accepted = savedLore()
        useStore { assertEquals(accepted, CampaignChronicle.restore(it.history(base, 0, revision))) }
        val context = trialJson.readTree(accepted.base.story.context(HeroLine("p1", MoveKind.QUESTION, null, "Что я помню?")))
        assertEquals(setOf("WIZARD"), context["group"]["worldTerms"]["lore"].fieldNames().asSequence().toSet())
    }

    @Test
    fun `bad create or edit never reaches the architect or mutates retained state`() {
        val invalid = trialJson.valueToTree<ObjectNode>(loreCompany(worldLoreTerms()))
        (invalid["worldTerms"]["lore"]["WIZARD"] as ObjectNode).put("pageId", "1")
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CREATE, invalid)) }
        assertTrue(contexts.isEmpty())
        useStore { assertNull(it.load(base)) }
        send(CampaignVerb.CREATE, loreCompany(worldLoreTerms()))
        val before = savedLore()
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.EDIT, mapOf("premise" to "Другой мир", "worldTerms" to invalid["worldTerms"])))
        }
        assertEquals(before, savedLore())
        assertEquals(1, contexts.size)
    }

    private fun savedLore(): CampaignSessionV2 {
        var state: CampaignSessionV2? = null
        useStore { state = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(state)
    }
}

private fun loreEntry() = WorldLore("Волхв", "Герой хранит сказания предков.", "Волхв (сказания)", 1)

private fun loreNode(entry: WorldLore = loreEntry()): ObjectNode = trialJson.valueToTree(
    WorldTerms("RU", mapOf("classWIZARD" to entry.title), mapOf(ClassBasis.WIZARD to entry)),
)

private fun ObjectNode.entry() = this["lore"]["WIZARD"] as ObjectNode

private fun worldLoreTerms(): WorldTerms {
    val names = WorldTermKeys.allowed.filterNot { it.startsWith("class") }.associateWith { "Иное имя" } +
        mapOf("classWIZARD" to "Волхв", "classBARD" to "Сказитель", "classDRUID" to "Лесовик")
    return WorldTerms(
        "RU",
        names,
        mapOf(
            ClassBasis.WIZARD to loreEntry(),
            ClassBasis.BARD to WorldLore("Сказитель", "Герой собирает песни предков.", "Былина", 2),
            ClassBasis.DRUID to WorldLore("Лесовик", "Герой оберегает старую рощу.", "Леший", 3),
        ),
    )
}

private fun loreCompany(terms: WorldTerms) = Company(
    "p1",
    "Острова сказаний",
    listOf(
        TrialHero("p1", "Элиан", ClassBasis.WIZARD, null),
        TrialHero("p2", "Мира", ClassBasis.BARD, null),
    ),
    terms,
)
