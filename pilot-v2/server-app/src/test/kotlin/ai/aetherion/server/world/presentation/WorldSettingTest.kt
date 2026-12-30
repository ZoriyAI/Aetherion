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

internal class WorldSettingTest {
    @Test
    fun `absent setting preserves the exact legacy wire format`() {
        val old = """{"locale":"RU","names":{}}"""
        val terms = trialJson.readValue(old, WorldTerms::class.java)
        assertNull(terms.setting)
        assertEquals(old, trialJson.writeValueAsString(terms))
        assertFalse(trialJson.valueToTree<JsonNode>(terms).has("setting"))
    }

    @Test
    fun `setting round trips in both locales without sourced roles or named peoples`() {
        for (locale in listOf("RU", "EN")) {
            val terms = WorldTerms(locale, emptyMap(), setting = agreedSetting().copy(peoples = emptyList()))
            val node = trialJson.valueToTree<JsonNode>(terms)
            assertEquals(terms, readWorldTerms(node))
            assertEquals(terms, trialJson.treeToValue(node, WorldTerms::class.java))
            assertFalse(node.has("lore"))
        }
    }

    @Test
    fun `all four setting fields are mandatory and coercion unknown keys and null are rejected`() {
        for (field in listOf("world", "era", "principles", "peoples")) {
            val node = settingNode()
            node.remove(field)
            assertBadSetting(node)
        }
        assertBadSetting(settingNode().put("extra", "Иное"))
        for (bad in listOf(null, true, 1, "Мир", emptyList<String>())) assertBadSetting(trialJson.valueToTree(bad))
        for (field in listOf("world", "era")) {
            for (bad in listOf(null, 1, true, emptyList<String>())) {
                assertBadSetting(settingNode().set<JsonNode>(field, trialJson.valueToTree(bad)))
            }
        }
        for (field in listOf("principles", "peoples")) {
            for (bad in listOf(null, "Люди", true, 1, listOf(null), listOf(1), listOf(true))) {
                assertBadSetting(settingNode().set<JsonNode>(field, trialJson.valueToTree(bad)))
            }
        }
    }

    @Test
    fun `list cardinality uniqueness and all individual length limits are enforced`() {
        val boundary = WorldSetting("М".repeat(90), "Э".repeat(90), listOf("П".repeat(160)), listOf("Н".repeat(60)))
        assertEquals(boundary, readWorldSetting(trialJson.valueToTree(boundary)))
        val maximal = agreedSetting().copy(principles = (1..4).map { "Принцип $it" }, peoples = (1..6).map { "Народ $it" })
        assertEquals(maximal, readWorldSetting(trialJson.valueToTree(maximal)))
        val invalid = listOf(
            "world" to "М".repeat(91), "era" to "Э".repeat(91), "principles" to listOf("П".repeat(161)),
            "peoples" to listOf("Н".repeat(61)), "principles" to emptyList<String>(),
            "principles" to (1..5).map { "Принцип $it" }, "peoples" to (1..7).map { "Народ $it" },
            "principles" to listOf("Память", "Память"), "peoples" to listOf("Люди", "Люди"),
        )
        for ((field, value) in invalid) assertBadSetting(settingNode().set<JsonNode>(field, trialJson.valueToTree(value)))
    }

    @Test
    fun `world era principles and peoples share the lore text restrictions`() {
        for (bad in listOf("", " ", "Мир\nиной", "Мир\u200B", "Мир\u2028иной", "<b>Мир</b>", "[Мир]", "`Мир`", "пример.ru")) {
            for ((field, value) in mapOf("world" to bad, "era" to bad, "principles" to listOf(bad), "peoples" to listOf(bad))) {
                assertBadSetting(settingNode().set<JsonNode>(field, trialJson.valueToTree(value)))
            }
        }
    }
}

internal class WorldSettingContextTest {
    @Test
    fun `both AI contexts retain the agreed setting when all class labels and lore are filtered out`() {
        val terms = WorldTerms(
            "RU",
            mapOf("classWIZARD" to "Волхв"),
            mapOf(ClassBasis.WIZARD to WorldLore("Волхв", "Герой хранит сказания.", "Волхв", 1)),
            agreedSetting(),
        )
        val group = Company("p1", "Свободные острова", listOf(TrialHero("p1", "Мира", ClassBasis.FIGHTER, null)), terms)
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Что известно о нашем мире?")
        for (narrowed in listOf(group.architectGroup(), group.narrationGroup(line))) {
            val selected = requireNotNull(narrowed.worldTerms)
            assertEquals(agreedSetting(), selected.setting)
            assertTrue(selected.names.isEmpty())
            assertNull(selected.lore)
            assertEquals(selected, readWorldTerms(trialJson.valueToTree(selected)))
        }
        val context = trialJson.readTree(Evening(group, settingScene(), emptyList()).context(line))
        assertEquals(settingNode(), context["group"]["worldTerms"]["setting"])
        assertEquals(terms, group.worldTerms)
    }
}

internal class WorldSettingCampaignTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        require(role == StoryRole.ARCHITECT)
        contexts.add(trialJson.readTree(context))
        trialJson.writeValueAsString(settingScene())
    }

    @Test
    fun `agreed world era and peoples survive edit undo accept reload and chronicle without lore`() {
        val terms = WorldTerms("RU", emptyMap(), setting = agreedSetting())
        val company = group.copy(worldTerms = terms)
        assertEquals(company, send(CampaignVerb.CREATE, company)["company"])
        assertEquals(settingNode(), contexts.last()["worldTerms"]["setting"])
        send(CampaignVerb.EDIT, mapOf("premise" to "Новый остров"))
        assertEquals(terms, savedSetting().base.story.group.worldTerms)
        val revised = terms.copy(setting = agreedSetting().copy(era = "Время открытых морей"))
        send(CampaignVerb.EDIT, mapOf("premise" to "Новый остров", "worldTerms" to revised))
        assertEquals(revised, savedSetting().base.story.group.worldTerms)
        send(CampaignVerb.UNDO)
        assertEquals(terms, savedSetting().base.story.group.worldTerms)
        send(CampaignVerb.ACCEPT)
        val accepted = savedSetting()
        useStore { assertEquals(accepted, CampaignChronicle.restore(it.history(base, 0, revision))) }
        assertEquals(company.worldTerms, accepted.base.story.group.worldTerms)
        val context = accepted.base.story.context(HeroLine("p1", MoveKind.QUESTION, null, "Что мы знаем об эпохе?"))
        assertEquals(settingNode(), trialJson.readTree(context)["group"]["worldTerms"]["setting"])
    }

    @Test
    fun `invalid settings fail before model invocation and preserve saved state`() {
        val badTerms = trialJson.valueToTree<ObjectNode>(WorldTerms("RU", emptyMap(), setting = agreedSetting()))
        badTerms.putNull("setting")
        val invalid = trialJson.valueToTree<ObjectNode>(group).set<JsonNode>("worldTerms", badTerms)
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CREATE, invalid)) }
        assertTrue(contexts.isEmpty())
        useStore { assertNull(it.load(base)) }
        send(CampaignVerb.CREATE, group.copy(worldTerms = WorldTerms("RU", emptyMap(), setting = agreedSetting())))
        val before = savedSetting()
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.EDIT, mapOf("premise" to "Иной мир", "worldTerms" to badTerms)))
        }
        assertEquals(before, savedSetting())
        assertEquals(1, contexts.size)
    }

    private fun savedSetting(): CampaignSessionV2 {
        var state: CampaignSessionV2? = null
        useStore { state = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(state)
    }
}

private fun agreedSetting() = WorldSetting(
    "Свободные острова",
    "Свободная эпоха",
    listOf("Каждый остров хранит собственную память.", "Переходы между островами открывают сами жители."),
    listOf("Островитяне", "Мореходы"),
)

private fun settingNode(): ObjectNode = trialJson.valueToTree(agreedSetting())

private fun assertBadSetting(node: JsonNode) {
    assertThrows(IllegalArgumentException::class.java) { readWorldSetting(node) }
    val terms = trialJson.valueToTree<ObjectNode>(WorldTerms("RU", emptyMap())).set<JsonNode>("setting", node)
    assertThrows(IllegalArgumentException::class.java) { readWorldTerms(terms) }
    assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(terms, WorldTerms::class.java) }
}

private fun settingScene() = Setting("Причал", "Мара", "Открыть переправу", "Рассвет", "Письмо", "Туман")
