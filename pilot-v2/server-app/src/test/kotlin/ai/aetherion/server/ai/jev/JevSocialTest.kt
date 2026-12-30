package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions

internal class JevSocialTest {
    @TempDir lateinit var dir: Path
    private val gm = StoryPort { _, context -> context }
    private val scene = """{"current":{"seat":"omit-seat","kind":"FREE","thread":null,"words":"Лея, предлагаю починить мост."},
        "people":[{"person":"Лея","need":"Хочет сохранить мост","down":false}],
        "recent":["omit-history"],"private":"omit-private"}"""
    private val reply = """{"model":"typesafe/jev-1.16-20261216","answers":{
        "need":{"type":"noul","noul":0.9},"objection":{"type":"noul","noul":0.1},"talk":{"type":"noul","noul":0.1},"uncertain":{"type":"noul","noul":0.1}}}"""
    private fun config(extra: String): String {
        val key = dir.socialFile("key", "sk-or-v1-" + "a".repeat(46))
        return dir.socialFile("profile", """{"enabled":true,"model":"$JEV_MODEL","keyFile":"$key"$extra}""").toString()
    }

    @Test fun optInSendsOnlyCurrentDeclarationAndNeedOnce() {
        var calls = 0
        val actor = campaignDirector(gm, CampaignVerb.SPEAK, config(""","socialMode":"advise"""")) { _, bytes ->
            calls++
            val body = trialJson.readTree(bytes)
            assertEquals(JEV_MODEL, body["model"].textValue())
            assertEquals(setOf("declaration", "recipient_need"), body["state"].fieldNames().asSequence().toSet())
            assertFalse(bytes.decodeToString().contains("omit-"))
            assertFalse(bytes.decodeToString().contains("Лея"))
            assertEquals("предлагаю починить мост.", body["state"]["declaration"].textValue())
            reply.toByteArray()
        }
        val result = trialJson.readTree(actor.propose(StoryRole.GM, scene))
        assertEquals("REVIEW_NEED", result["socialAdvice"]["signal"].textValue())
        assertEquals("Лея", result["socialAdvice"]["person"].textValue())
        assertEquals(trialJson.readTree(scene)["current"], result["current"])
        assertEquals(scene, actor.propose(StoryRole.GM, scene))
        assertEquals(1, calls)
    }

    @Test fun legacyOffInvalidAndOtherCommandsNeverSend() {
        var calls = 0
        val never = { _: String, _: ByteArray ->
            calls++
            reply.toByteArray()
        }
        for (extra in listOf(
            "",
            ""","socialMode":"off"""",
            ""","socialMode":"yes"""",
            ""","socialMode":null""",
            ""","socialMode":true""",
            ""","socialMode":"advise","unknown":1""",
        )) {
            assertEquals(scene, campaignDirector(gm, CampaignVerb.SPEAK, config(extra), never).propose(StoryRole.GM, scene))
        }
        val on = config(""","socialMode":"advise","parleyMode":"off"""")
        for (verb in listOf(CampaignVerb.CONFIRM, CampaignVerb.CANCEL, CampaignVerb.NPC_STEP, null)) {
            assertEquals(scene, campaignDirector(gm, verb, on, never).propose(StoryRole.GM, scene))
        }
        for (role in StoryRole.entries.filter { it != StoryRole.GM }) {
            assertEquals(scene, campaignDirector(gm, CampaignVerb.SPEAK, on, never).propose(role, scene))
        }
        assertEquals(0, calls)
    }

    @Test fun questionsRepairsUnknownNeedsAndAmbiguousRecipientsStayLocal() {
        val on = config(""","socialMode":"advise"""")
        var calls = 0
        val never = { _: String, _: ByteArray ->
            calls++
            reply.toByteArray()
        }
        val cases = listOf(
            scene.replace("FREE", "QUESTION"), scene.replace("Лея,", "Жителям:"),
            scene.replace("Хочет сохранить мост", ""), scene.replace("предлагаю", "Bearer secret"),
            scene.replace("\"private\":", "\"worldResponseOnly\":true,\"private\":"),
            scene.replace("\"private\":", "\"validationError\":\"BAD\",\"private\":"),
            scene.replace("\"private\":", "\"clarification\":{},\"private\":"),
            scene.replace("\"thread\":null", "\"thread\":\"CENTRAL\""),
            scene.replace("\"down\":false}", "\"down\":false},{\"person\":\"Лея\",\"need\":\"Иная цель\"}"),
        )
        for (input in cases) assertEquals(input, campaignDirector(gm, CampaignVerb.SPEAK, on, never).propose(StoryRole.GM, input))
        assertEquals(0, calls)
    }

    @Test fun observeAbstainAndInvalidModelPreserveContext() {
        var observed = 0
        val observe = campaignDirector(gm, CampaignVerb.SPEAK, config(""","socialMode":"observe"""")) { _, _ ->
            observed++
            reply.toByteArray()
        }
        assertEquals(scene, observe.propose(StoryRole.GM, scene))
        assertEquals(1, observed)
        val on = config(""","socialMode":"advise"""")
        for (bad in listOf(
            "{}",
            reply.replace("0.9", "0.79"),
            reply.replace("0.1", "0.5"),
            reply.replace("1216", "1217"),
            reply.replace("0.9", "\"0.9\""),
            reply + reply,
        )) {
            assertEquals(scene, campaignDirector(gm, CampaignVerb.SPEAK, on) { _, _ -> bad.toByteArray() }.propose(StoryRole.GM, scene))
        }
    }

    @Test fun timeoutAndFreshRetryPreserveContextWithoutRepeatingGm() {
        val on = config(""","socialMode":"advise"""")
        var attempts = 0
        repeat(2) {
            val actor = campaignDirector(gm, CampaignVerb.SPEAK, on) { _, _ ->
                attempts++
                throw java.util.concurrent.TimeoutException()
            }
            assertEquals(scene, actor.propose(StoryRole.GM, scene))
            assertEquals(scene, actor.propose(StoryRole.GM, scene))
        }
        assertEquals(2, attempts)
        var gmCalls = 0
        val failure = StoryPort { _, _ ->
            gmCalls++
            error("GM unavailable")
        }
        val actor = campaignDirector(failure, CampaignVerb.SPEAK, on) { _, _ -> reply.toByteArray() }
        assertThrows(IllegalStateException::class.java) { actor.propose(StoryRole.GM, scene) }
        assertEquals(1, gmCalls)
    }
}

private fun Path.socialFile(name: String, value: String): Path = Files.setPosixFilePermissions(
    Files.writeString(resolve(name), value),
    PosixFilePermissions.fromString("rw-------"),
)
