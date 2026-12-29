package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class WorldOriginTest {
    @Test
    fun `origins and selected hero reference round trip in both locales`() {
        for (locale in listOf("RU", "EN")) {
            val node = originCompany(locale)
            val company = trialJson.treeToValue(node, Company::class.java)
            assertEquals(node, trialJson.valueToTree<JsonNode>(company))
            val line = HeroLine("p1", MoveKind.QUESTION, null, "Что у воды?")
            for (context in listOf(company.architectGroup(), company.narrationGroup(line))) {
                val actual = trialJson.valueToTree<JsonNode>(context)
                assertEquals(node.at("/worldTerms/setting/origins"), actual.at("/worldTerms/setting/origins"))
                assertEquals(node["heroes"], actual["heroes"])
            }
        }
    }

    @Test
    fun `omitted origins and originId keep exact old bytes`() {
        val old = """{"starter":"p1","premise":"Мир рек",""" +
            """"heroes":[{"seat":"p1","character":"Мира","basis":"FIGHTER","skin":null}],""" +
            """"worldTerms":{"locale":"RU","names":{},""" +
            """"setting":{"world":"Мир рек","era":"Эра лодок","principles":["Реки связывают города"],"peoples":["Мореходы"]}}}"""
        assertEquals(old, trialJson.writeValueAsString(trialJson.readValue(old, Company::class.java)))
    }

    @Test
    fun `origin list enforces positional identity full coverage and closed training contract`() {
        val invalid = listOf<Any?>(null, "origin-1", true, 1, emptyList<String>())
        for (value in invalid) assertInvalid(originCompany().also { setting(it).set<JsonNode>("origins", trialJson.valueToTree(value)) })
        for (field in listOf("id", "life", "example", "background")) {
            assertInvalid(originCompany().also { origin(it).remove(field) })
            for (value in listOf(null, true, 0, emptyList<String>(), emptyMap<String, String>())) {
                assertInvalid(originCompany().also { origin(it).set<JsonNode>(field, trialJson.valueToTree(value)) })
            }
        }
    }

    @Test
    fun `origin ids and backgrounds must come from the contract`() {
        for (value in listOf("", " origin-1", "origin-0", "origin-2", "origin-7")) {
            assertInvalid(originCompany().also { origin(it).put("id", value) })
        }
        for (value in listOf("", "sage", "WIZARD", "SAGE ")) assertInvalid(originCompany().also { origin(it).put("background", value) })
    }

    @Test
    fun `origin prose is bounded and must be a safe single line`() {
        for (field in listOf("life", "example")) {
            for (value in listOf("", " ", "Д".repeat(141), "Мир\nиной", "Мир\u2028иной")) {
                assertInvalid(originCompany().also { origin(it).put(field, value) })
            }
            val valid = originCompany().also { origin(it).put(field, "Д".repeat(140)) }
            assertEquals(valid, trialJson.valueToTree<JsonNode>(trialJson.treeToValue(valid, Company::class.java)))
        }
    }

    @Test
    fun `origin coverage is exact for all supported backgrounds`() {
        assertInvalid(originCompany().also { origin(it).put("bonus", 2) })
        assertInvalid(originCompany().also { setting(it).withArray("peoples").add("Островитяне") })
        assertInvalid(originCompany().also { setting(it).withArray("origins").add(origin(it).deepCopy()) })
        assertInvalid(originCompany().also { setting(it).withArray("peoples").removeAll() })
        for (background in CharacterSheetBackground.entries) {
            val valid = originCompany().also { origin(it).put("background", background.name) }
            assertEquals(valid, trialJson.valueToTree<JsonNode>(trialJson.treeToValue(valid, Company::class.java)))
        }
    }

    @Test
    fun `hero origin rejects null coercion unknown identity and mismatched heritage`() {
        for (value in listOf(null, true, 1, emptyList<String>(), "", "origin-2", "origin-7")) {
            assertInvalid(originCompany().also { (it["heroes"][0] as ObjectNode).set<JsonNode>("originId", trialJson.valueToTree(value)) })
        }
        assertInvalid(originCompany().also { (it["heroes"][0] as ObjectNode).put("heritage", "Иной народ") })
        assertInvalid(originCompany().also { (it["heroes"][0] as ObjectNode).remove("heritage") })
        assertInvalid(originCompany().also { setting(it).remove("origins") })
        assertInvalid(originCompany().also { (it["worldTerms"] as ObjectNode).remove("setting") })
        assertInvalid(originCompany().also { it.remove("worldTerms") })
    }

    @Test
    fun `every permitted origin position round trips and order cannot be swapped`() {
        val node = originCompany()
        val peoples = setting(node).withArray("peoples")
        val origins = setting(node).withArray("origins")
        for (index in 2..6) {
            peoples.add("Народ $index")
            origins.add(origin(node).deepCopy().put("id", "origin-$index"))
        }
        assertEquals(node, trialJson.valueToTree<JsonNode>(trialJson.treeToValue(node, Company::class.java)))
        val first = origins[0]
        origins.set(0, origins[1])
        origins.set(1, first)
        assertInvalid(node)
    }

    @Test
    fun `origin identity does not grant mechanics to any of the twelve classes`() {
        for (basis in ClassBasis.entries) {
            val hero = TrialHero("p1", "Мира", basis, null)
            val input = characterInput(basis)
            val baseline = input.build(hero)
            val changed = input.build(hero.copy(heritage = "Мореходы", originId = "origin-1"))
            assertEquals(baseline.actorState(baseline.maximumHp), changed.actorState(changed.maximumHp))
            assertEquals(baseline.armorClass, changed.armorClass)
            for (skill in Skill.entries) assertEquals(baseline.skills().bonus(skill), changed.skills().bonus(skill))
        }
    }

    @Test
    fun `duplicate JSON members fail before origin decoding`() {
        val valid = originCompany().toString()
        for ((field, value) in listOf("id" to "origin-1", "life" to "Герой учился хранить речные записи.", "originId" to "origin-1")) {
            val duplicate = valid.replace("\"$field\":\"$value\"", "\"$field\":\"$value\",\"$field\":\"$value\"")
            assertThrows(com.fasterxml.jackson.core.JsonProcessingException::class.java) {
                trialJson.readValue(duplicate, Company::class.java)
            }
        }
    }

    private fun assertInvalid(node: ObjectNode) {
        assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(node, Company::class.java) }
    }
}

internal class WorldOriginCampaignTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<Pair<StoryRole, JsonNode>>()
    override val gm = StoryPort { role, context ->
        contexts.add(role to trialJson.readTree(context))
        trialJson.writeValueAsString(
            when (role) {
                StoryRole.ARCHITECT -> Setting("Причал", "Таир", "Укрыть лодку", "Тихий вечер", "Канат", "Фонарь")
                StoryRole.GM -> Narration(NarrationKind.ANSWER, "Лодки у воды.", "")
                else -> error("Unexpected role $role")
            },
        )
    }

    @Test
    fun `two seats survive SQLite reopen replay world replacement undo and GM context`() {
        val node = originCompany()
        val second = (node["heroes"][0] as ObjectNode).deepCopy().put("seat", "p2").put("character", "Таира")
        node.withArray("heroes").add(second)
        val create = cmd(CampaignVerb.CREATE, node)
        send(CampaignVerb.CREATE, node)
        assertEquals(node, trialJson.valueToTree<JsonNode>(saved().base.story.group))
        run(create)
        assertEquals(1, contexts.size)
        send(CampaignVerb.EDIT, mapOf("premise" to "Мир светлых рек"))
        assertEquals(node["heroes"], trialJson.valueToTree<JsonNode>(saved().base.story.group.heroes))
        val changed = node.deepCopy()
        setting(changed).withArray("peoples").set(0, trialJson.nodeFactory.textNode("Хранители переправ"))
        changed["heroes"].forEach { (it as ObjectNode).put("heritage", "Хранители переправ") }
        val edit = mapOf("premise" to "Мир светлых рек", "worldTerms" to changed["worldTerms"], "heroes" to changed["heroes"])
        send(CampaignVerb.EDIT, edit)
        assertEquals(changed["heroes"], trialJson.valueToTree<JsonNode>(saved().base.story.group.heroes))
        send(CampaignVerb.UNDO)
        assertEquals(node["heroes"], trialJson.valueToTree<JsonNode>(saved().base.story.group.heroes))
        send(CampaignVerb.ACCEPT)
        val accepted = saved()
        useStore { assertEquals(accepted, CampaignChronicle.restore(it.history(base, 0, revision))) }
        send(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine("p1", MoveKind.QUESTION, null, "Что у воды?")))
        val gmContext = contexts.last { it.first == StoryRole.GM }.second
        assertEquals(node["heroes"], gmContext.at("/group/heroes"))
        assertEquals(node.at("/worldTerms/setting/origins"), gmContext.at("/group/worldTerms/setting/origins"))
    }

    @Test
    fun `invalid origins and stale references reject atomically before model or storage`() {
        val bad = originCompany().also { (it["heroes"][0] as ObjectNode).put("heritage", "Иной народ") }
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CREATE, bad)) }
        useStore { assertNull(it.load(base)) }
        assertTrue(contexts.isEmpty())
        val node = originCompany()
        send(CampaignVerb.CREATE, node)
        val before = saved()
        val terms = (node["worldTerms"] as ObjectNode).deepCopy()
        (terms["setting"] as ObjectNode).withArray("peoples").set(0, trialJson.nodeFactory.textNode("Иной народ"))
        for (replacement in listOf<JsonNode>(terms, trialJson.nullNode())) {
            assertThrows(IllegalArgumentException::class.java) {
                run(cmd(CampaignVerb.EDIT, mapOf("premise" to "Иной мир", "worldTerms" to replacement)))
            }
            assertEquals(before, saved())
            assertEquals(1, contexts.size)
        }
    }

    @Test
    fun `custom heritage drops reference explicitly and remains independent of training`() {
        val node = originCompany()
        send(CampaignVerb.CREATE, node)
        val hero = (node["heroes"][0] as ObjectNode).deepCopy().also { it.remove("originId") }.put("heritage", "Свой образ")
        send(CampaignVerb.EDIT, mapOf("premise" to "Мир рек", "heroes" to listOf(hero)))
        assertFalse(trialJson.valueToTree<JsonNode>(saved().base.story.group.heroes[0]).has("originId"))
        send(CampaignVerb.ACCEPT)
        val independent = characterInput(ClassBasis.FIGHTER)
        send(CampaignVerb.SHEET, independent)
        assertEquals(independent.background, saved().base.sheets.getValue("p1").background)
    }

    @Test
    fun `selected origin never forces its recommended sheet background on reopen`() {
        val node = originCompany()
        send(CampaignVerb.CREATE, node)
        send(CampaignVerb.ACCEPT)
        val independent = characterInput(ClassBasis.FIGHTER)
        assertTrue(independent.background != CharacterSheetBackground.SAGE)
        send(CampaignVerb.SHEET, independent)
        assertEquals(independent, saved().base.sheets.getValue("p1"))
        assertEquals(node["heroes"], trialJson.valueToTree<JsonNode>(saved().base.story.group.heroes))
    }

    private fun saved(): CampaignSessionV2 {
        var result: CampaignSessionV2? = null
        useStore { result = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(result)
    }
}

private fun setting(node: ObjectNode): ObjectNode = node.at("/worldTerms/setting") as ObjectNode
private fun origin(node: ObjectNode): ObjectNode = node.at("/worldTerms/setting/origins/0") as ObjectNode

private fun originCompany(locale: String = "RU"): ObjectNode = trialJson.readTree(
    """{"starter":"p1","premise":"Мир рек","heroes":[{"seat":"p1","character":"Мира","basis":"FIGHTER","skin":null,"heritage":"Мореходы","originId":"origin-1"}],
        "worldTerms":{"locale":"$locale","names":{},"setting":{"world":"Мир рек","era":"Эра лодок","principles":["Реки связывают города"],"peoples":["Мореходы"],
        "origins":[{"id":"origin-1","life":"Герой учился хранить речные записи.","example":"Узнать знак мастера на лодке.","background":"SAGE"}]}}}""",
) as ObjectNode
