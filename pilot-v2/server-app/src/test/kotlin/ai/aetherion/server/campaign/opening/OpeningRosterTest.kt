package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Exercise untrusted replies without granting the extractor access to a tool menu or the full draft. */
internal class OpeningRosterTest {
    private val one = """{"explicitCount":1,"countText":"одна мастерица","residents":[{"name":"Ива","role":"мастерица"}]}"""
    private val premise = "Ждёт одна мастерица Ива. Ника пока в дороге."
    private val scene = trialJson.createObjectNode().put("premise", premise).apply {
        putArray("heroes").addObject().put("character", "Ника").put("basis", "BARD")
        putObject("worldTerms").put("locale", "RU").put("private", "omit")
        putObject("editingDraft").putArray("people").addObject().put("person", "Ива").put("role", "ученица").put("need", "omit")
    }

    private fun read(answer: String): OpeningRoster =
        OpeningRoster.extract(scene.deepCopy().without<ObjectNode>("editingDraft"), StoryPort { _, _ -> answer })

    @Test
    fun singlePersonClosesBothOtherSlotsWithoutGrantingAPower() {
        val plan = OpeningRoster.extract(
            scene,
            StoryPort { role, raw ->
                assertEquals(StoryRole.ARCHITECT, role)
                val query = trialJson.readTree(raw)
                val allowed = setOf("premise", "heroNames", "existingPeople", "locale", "openingRosterQuery")
                assertEquals(allowed, query.fieldNames().asSequence().toSet())
                assertEquals("Ника", query.at("/heroNames/0").asText())
                assertEquals("ученица", query.at("/existingPeople/0/role").asText())
                assertFalse("omit" in raw || "BARD" in raw)
                one.replaceFirst("{", """{"keepExisting":false,""")
            },
        )
        val fixed = trialJson.readTree(plan.constrain(scene)).path("openingRoster")
        assertEquals(8, fixed.size())
        assertEquals("мастерица", fixed.path("personRole").textValue())
        assertEquals("", fixed.path("secondNeed").textValue())
        assertEquals("", fixed.path("thirdPerson").textValue())
        plan.verify(fixed.toString())
        assertThrows(InvalidCampaignDraft::class.java) { plan.verify((fixed as ObjectNode).put("secondPerson", "Иса").toString()) }
    }

    @Test
    fun atmosphereOnlyEditUsesExactStoredSpellingInsteadOfAnotherModelTranslation() {
        val keep = """{"keepExisting":true,"explicitCount":null,"countText":null,"residents":[]}"""
        scene.put("premise", "Поменяй освещение.")
        fun plan(reply: String) = OpeningRoster.extract(scene, StoryPort { _, _ -> reply })
        val fixed = trialJson.readTree(plan(keep).constrain(scene.deepCopy())).path("openingRoster")
        assertEquals("Ива", fixed.path("person").asText())
        assertEquals("ученица", fixed.path("personRole").asText())
        assertEquals("", fixed.path("secondPerson").textValue())
        assertThrows(InvalidCampaignDraft::class.java) { plan(keep.replace("true", """"true"""")) }
        assertThrows(InvalidCampaignDraft::class.java) { read(keep) }
        assertThrows(InvalidCampaignDraft::class.java) { plan(one) }
    }

    @Test
    fun explicitlyNamedResidentIsRequiredEvenWhenOtherAttendeesAreUnknown() {
        val answer = one.replace(":1,", ":null,").replace("одна мастерица", "мастерица Ива")
        val plan = read(answer)
        val request = trialJson.readTree(plan.constrain(scene.deepCopy()))
        assertFalse(request.has("openingRosterSize"))
        assertEquals(2, request.path("openingRoster").size())
        plan.verify("""{"person":"Ива","personRole":"мастерица","secondPerson":"Света"}""")
        assertThrows(InvalidCampaignDraft::class.java) { plan.verify("""{"person":"Иван","personRole":"мастерица"}""") }
        scene.put("premise", "Ждёт одна мастерица Иванна.")
        assertThrows(InvalidCampaignDraft::class.java) { read(one) }
    }

    @Test
    fun retainedNamesUseTheSameLimitAsTheCampaignParser() {
        val name = "А".repeat(SceneResidents.NAME_LIMIT)
        (scene.at("/editingDraft/people/0") as ObjectNode).put("person", name)
        val keep = """{"keepExisting":true,"explicitCount":null,"countText":null,"residents":[]}"""
        val plan = OpeningRoster.extract(scene, StoryPort { _, _ -> keep })
        assertEquals(name, trialJson.readTree(plan.constrain(scene)).at("/openingRoster/person").asText())
    }

    @Test
    fun noExplicitCountLeavesTheDraftOpen() {
        val plan = read("""{"explicitCount":null,"countText":null,"residents":[]}""")
        assertEquals(scene, trialJson.readTree(plan.constrain(scene.deepCopy())))
    }

    @Test
    fun malformedOrUnsupportedClaimsCannotSilentlyBecomeAnOpenDraft() {
        val failures = listOf(
            "null", "{}", "[", one + one, one.replace(":1,", ":true,"), one.replace(":1,", ":4,"),
            one.replace(":1,", ":2,"), one.replace(":1,", ":null,").replace(""""Ива"""", "null"), one.replace(":1,", ":1.5,"),
            one.replace("одна мастерица", "четыре"), one.replace("Ива", "Ника"), one.replace("Ива", "Анна"),
            one.replace("[{", "[null,{"), one.replace("Ива", " "), one.replace("Ива", "Ива\u200b"),
            one.replace("мастерица\"", "x".repeat(81) + "\""), one.replace("\"role\"", "\"hp\":10,\"role\""),
            one.replace("\"name\"", "\"name\":null,\"name\""), one.replace("\"name\":\"Ива\"", "\"name\":17"),
        )
        failures.forEach { answer ->
            val invalid = assertThrows(InvalidCampaignDraft::class.java, { read(answer) }, answer)
            assertEquals("INVALID_OPENING_ROSTER", invalid.reason)
        }
    }

    @Test
    fun unnamedResidentsKeepAllThreeDistinctGoalsAndRepeatedOccupationsOpen() {
        val query = """{"explicitCount":3,"countText":"трое","residents":[{"name":null,"role":"мастер"},
            {"name":null,"role":"мастер"},{"name":null,"role":null}]}"""
        scene.put("premise", "В мастерской трое — два мастера и некто в плаще.")
        val plan = read(query)
        val fixed = trialJson.readTree(plan.constrain(scene)).path("openingRoster")
        assertEquals(setOf("personRole", "secondRole"), fixed.fieldNames().asSequence().toSet())
        assertThrows(InvalidCampaignDraft::class.java) { plan.verify("""{"person":"А","secondPerson":"Б"}""") }
    }
}
