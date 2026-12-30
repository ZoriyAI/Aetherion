package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class HeroIdentityTest {
    private val legacy = """{"seat":"p1","character":"Леон","basis":"FIGHTER","skin":null}"""

    @Test
    fun `absent gender preserves exact legacy bytes and never infers gender from presentation`() {
        val hero = trialJson.readValue(legacy, TrialHero::class.java)
        assertNull(hero.gender)
        assertNull(hero.heritage)
        assertEquals(legacy, trialJson.writeValueAsString(hero))
        val changed = hero.copy(character = "Мария", skin = "Дочь луны")
        assertNull(changed.gender)
        assertNull(changed.heritage)
        assertFalse(trialJson.valueToTree<JsonNode>(changed).has("gender"))
    }

    @Test
    fun `both explicit genders round trip without changing mechanical identity`() {
        for (gender in HeroGender.entries) {
            val node = trialJson.readTree(legacy).deepCopy<ObjectNode>().put("gender", gender.name)
            val hero = trialJson.treeToValue(node, TrialHero::class.java)
            assertEquals(gender, hero.gender)
            assertEquals(node, trialJson.valueToTree<JsonNode>(hero))
            assertEquals(ClassBasis.FIGHTER, hero.basis)
        }
    }

    @Test
    fun `identity choice cannot change any of the twelve class sheets`() {
        for (basis in ClassBasis.entries) {
            val hero = TrialHero("p1", "Незнакомец", basis, "Странник")
            val input = characterInput(basis)
            val baseline = input.build(hero)
            for (gender in HeroGender.entries) {
                assertSameMechanics(baseline, input.build(hero.copy(gender = gender, heritage = "Народ речных островов")))
            }
        }
    }

    private fun assertSameMechanics(baseline: CharacterSheet, changed: CharacterSheet) {
        assertEquals(baseline.actorState(baseline.maximumHp), changed.actorState(changed.maximumHp))
        assertEquals(baseline.armorClass, changed.armorClass)
        assertEquals(baseline.hitDie, changed.hitDie)
        assertEquals(baseline.proficiencyBonus, changed.proficiencyBonus)
        assertEquals(baseline.armorTraining, changed.armorTraining)
        assertEquals(baseline.weaponTraining, changed.weaponTraining)
        for (ability in CheckAbility.entries) assertEquals(baseline.savingThrowBonus(ability), changed.savingThrowBonus(ability))
        for (skill in Skill.entries) assertEquals(baseline.skills().bonus(skill), changed.skills().bonus(skill))
    }

    @Test
    fun `every supported table size preserves explicit choices and leaves missing ones unknown`() {
        for (count in 1..4) {
            val heroes = (1..count).map { index ->
                TrialHero("p$index", "Герой $index", ClassBasis.FIGHTER, null, HeroGender.entries.getOrNull(index - 1))
            }
            val company = Company("p1", "Новая земля", heroes)
            val data = trialJson.valueToTree<JsonNode>(company)
            assertEquals(company, trialJson.treeToValue(data, Company::class.java))
            for (index in 0 until count) assertEquals(index < 2, data["heroes"][index].has("gender"))
        }
    }

    @Test
    fun `present gender rejects null coercion unknown values and malformed legacy fields`() {
        for (value in invalidHeroGenders()) {
            val node = trialJson.readTree(legacy).deepCopy<ObjectNode>()
            node.set<JsonNode>("gender", trialJson.valueToTree(value))
            assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(node, TrialHero::class.java) }
        }
        for (field in listOf("seat", "character", "basis", "skin")) {
            val node = trialJson.readTree(legacy).deepCopy<ObjectNode>()
            node.remove(field)
            assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(node, TrialHero::class.java) }
        }
        val node = trialJson.readTree(legacy).deepCopy<ObjectNode>().put("extra", "FEMALE")
        assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(node, TrialHero::class.java) }
    }
}

internal class HeroIdentityCampaignTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<Pair<StoryRole, JsonNode>>()
    override val gm = StoryPort { role, context ->
        contexts.add(role to trialJson.readTree(context))
        val answer = when (role) {
            StoryRole.ARCHITECT -> Setting("Причал", "Таир", "Укрыть лодку", "Тихий вечер", "Канат", "Фонарь")
            StoryRole.GM -> Narration(NarrationKind.ANSWER, "Лодки у воды.", "")
            else -> error("Unexpected role $role")
        }
        trialJson.writeValueAsString(answer)
    }

    @Test
    fun `create reopen replay edit undo and accepted history preserve each players choice`() {
        val heroes = group.heroes.mapIndexed { index, hero ->
            hero.copy(gender = HeroGender.entries[index], heritage = "Народ острова ${index + 1}")
        }
        val original = group.copy(heroes = heroes)
        val create = cmd(CampaignVerb.CREATE, original)
        assertEquals(original, send(CampaignVerb.CREATE, original)["company"])
        val first = savedIdentity()
        assertEquals(original, first.base.story.group)
        assertEquals(original, run(create)["company"])
        assertEquals(1, contexts.size)
        assertEquals(heroes, contexts.last().second["heroes"].map { trialJson.treeToValue(it, TrialHero::class.java) })
        send(CampaignVerb.EDIT, mapOf("premise" to "Мир лун"))
        assertEquals(heroes, savedIdentity().base.story.group.heroes)
        val changed = heroes.map { it.copy(gender = if (it.gender == HeroGender.FEMALE) HeroGender.MALE else null, heritage = null) }
        send(CampaignVerb.EDIT, mapOf("premise" to "Мир лун", "heroes" to changed))
        assertEquals(changed, savedIdentity().base.story.group.heroes)
        assertEquals("MALE", contexts.last().second.at("/heroes/0/gender").asText())
        assertFalse(contexts.last().second.at("/heroes/1").has("gender"))
        assertFalse(contexts.last().second.at("/heroes/0").has("heritage"))
        assertEquals("FEMALE", contexts.last().second.at("/editingDraft/group/heroes/0/gender").asText())
        send(CampaignVerb.UNDO)
        assertEquals(heroes, savedIdentity().base.story.group.heroes)
        send(CampaignVerb.ACCEPT)
        val accepted = savedIdentity()
        useStore { assertEquals(accepted, CampaignChronicle.restore(it.history(base, 0, revision))) }
        send(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine("p1", MoveKind.QUESTION, null, "Что у воды?")))
        val gmContext = contexts.last { it.first == StoryRole.GM }.second
        assertEquals("FEMALE", gmContext.at("/group/heroes/0/gender").asText())
        assertEquals("MALE", gmContext.at("/group/heroes/1/gender").asText())
        assertEquals("Народ острова 1", gmContext.at("/group/heroes/0/heritage").asText())
        assertEquals(heroes, savedIdentity().base.story.group.heroes)
    }

    @Test
    fun `invalid creation and roster edits preserve exact storage and avoid model calls`() {
        val invalidInputs = invalidHeroGenders().map { invalidGroup(it) } + invalidHeroHeritages().map { invalidGroup(it, "heritage") }
        for (invalid in invalidInputs) {
            assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CREATE, invalid)) }
            useStore { assertNull(it.load(base)) }
            assertTrue(contexts.isEmpty())
        }
        send(CampaignVerb.CREATE, group)
        val before = savedIdentity()
        for (invalid in invalidInputs) {
            val edit = mapOf("premise" to "Другая земля", "heroes" to invalid["heroes"])
            assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.EDIT, edit)) }
            assertEquals(before, savedIdentity())
            assertEquals(1, contexts.size)
        }
    }

    private fun invalidGroup(value: Any?, field: String = "gender"): ObjectNode {
        val node = trialJson.valueToTree<ObjectNode>(group)
        (node["heroes"][0] as ObjectNode).set<JsonNode>(field, trialJson.valueToTree(value))
        return node
    }

    private fun savedIdentity(): CampaignSessionV2 {
        var result: CampaignSessionV2? = null
        useStore { result = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(result)
    }
}

private fun invalidHeroGenders(): List<Any?> = listOf(
    null, 0, 1, 1.5, true, false, "", "female", " MALE", "OTHER", emptyList<String>(), emptyMap<String, String>(),
)
