package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions

internal class JevParleyTest(@TempDir private val dir: Path) {
    private val scene = """{"influence":{"words":"Починю передатчик в обмен на ночлег","need":"Хочет связаться со станцией",
        "hero":"omit-hero","place":"omit-place","person":"omit-name","recent":["omit-secret"],"previousFailures":["omit-old"]}}"""
    private val reply = """{"model":"typesafe/jev-1.16-20261216","answers":{
        "leverage":{"type":"noul","noul":0.8},"contrary":{"type":"noul","noul":0.12},"satisfied":{"type":"noul","noul":0.15}}}"""
    private val gm = StoryPort { _, data -> data }

    private fun privateFile(key: String, body: String) =
        Files.setPosixFilePermissions(Files.writeString(dir.resolve(key), body), PosixFilePermissions.fromString("rw-------"))

    private fun path(mode: String): String {
        val key = privateFile("test-key", "sk-or-v1-" + "a".repeat(46))
        return privateFile("profile", """{"enabled":true,"model":"$JEV_MODEL","keyFile":"$key"$mode}""").toString()
    }

    @Test
    fun optInSendsOnlyWordsAndNeedAndOnlyAnInternalCueReachesTheGm() {
        var calls = 0
        val port = campaignDirector(gm, CampaignVerb.CONFIRM, path(""","parleyMode":"advise"""")) { _, body ->
            calls++
            val data = trialJson.readTree(body)
            val fields = trialJson.readTree(scene).required("influence")
            assertEquals(setOf("declaration", "recipient_context"), data.required("state").fieldNames().asSequence().toSet())
            assertEquals(fields["words"], data["state"]["declaration"])
            assertEquals(fields["need"], data["state"]["recipient_context"])
            assertEquals(setOf("leverage", "contrary", "satisfied"), data["questions"].fieldNames().asSequence().toSet())
            assertFalse(body.decodeToString().contains("omit-"))
            reply.toByteArray()
        }
        val result = trialJson.readTree(port.propose(StoryRole.TACTIC, scene))
        assertEquals("REVIEW_NEED", result["parleyAdvice"]?.textValue())
        assertEquals(trialJson.readTree(scene)["influence"], result["influence"])
        assertEquals(2, result.size())
        assertEquals(1, calls)
    }

    @Test
    fun offUnknownLegacyCancellationVotingAndOtherRolesNeverSend() {
        val on = path(""","parleyMode":"advise"""")
        val never = { _: String, _: ByteArray -> throw AssertionError("not an assessment") }
        for (verb in listOf(CampaignVerb.SPEAK, CampaignVerb.CANCEL, CampaignVerb.NPC_STEP, null)) {
            assertEquals(scene, campaignDirector(gm, verb, on, never).propose(StoryRole.TACTIC, scene))
        }
        val port = campaignDirector(gm, CampaignVerb.CONFIRM, on, never)
        for (data in listOf("{}", """{"influence":{}}""", scene.replace("Починю", "Bearer abcdef"), scene.replace("Хочет", "sk-or-v1-"))) {
            assertEquals(data, port.propose(StoryRole.TACTIC, data))
        }
        assertEquals(scene, port.propose(StoryRole.CHECK, scene))
        for (config in listOf("", ""","parleyMode":true""", ""","parleyMode":"off"""", ""","parleyMode":"yes"""")) {
            assertEquals(scene, campaignDirector(gm, CampaignVerb.CONFIRM, path(config), never).propose(StoryRole.TACTIC, scene))
        }
    }

    @Test
    fun goodwillAndTaskForceAreNotCredentialsAndVoiceIsNeverSent() {
        val enabled = path(""","parleyMode":"advise"""")
        var sent = 0
        val port = campaignDirector(gm, CampaignVerb.CONFIRM, enabled) { _, _ ->
            sent++
            reply.toByteArray()
        }
        val words = "I offer a token of goodwill to the task-force."
        port.propose(StoryRole.TACTIC, scene.replace("Починю", words))
        assertEquals(1, sent)
        for (secret in listOf("sk-example", "token=example", "xsk-or-v1-example", "пароль: пример")) {
            port.propose(StoryRole.TACTIC, scene.replace("Починю", secret))
        }
        port.propose(StoryRole.TACTIC, """{"parleyVoice":{"speaker":"Лея"}}""")
        assertEquals(1, sent)
    }

    @Test
    fun observeFaultsAndConflictingSignalsPreserveTheExactContext() {
        val observe = path(""","parleyMode":"observe"""")
        var calls = 0
        val shadow = campaignDirector(gm, CampaignVerb.CONFIRM, observe) { _, _ ->
            calls++
            reply.toByteArray()
        }
        assertEquals(scene, shadow.propose(StoryRole.TACTIC, scene))
        assertEquals(1, calls)
        val on = path(""","parleyMode":"advise"""")
        for (bad in listOf(
            "", "{}", reply.replace("0.12", "0.30"), reply.replace("0.15", "0.54"), reply.replace("0.8", "0.79999999999999999"),
            reply.replace("0.15", "1.01"), reply.replace("0.8", "\"0.95\""), reply.replace("leverage", "unknown"),
            reply.replace("0.12", "0.1,\"noul\":0.2"), reply.replace("1216", "1217"), reply + reply,
        )) {
            val port = campaignDirector(gm, CampaignVerb.CONFIRM, on) { _, _ -> bad.toByteArray() }
            assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        }
        val fallback = campaignDirector(gm, CampaignVerb.CONFIRM, on) { _, _ -> error("no connection") }
        assertEquals(scene, fallback.propose(StoryRole.TACTIC, scene))
        var attempts = 0
        val failing = StoryPort { _, _ ->
            attempts++
            error("story unavailable")
        }
        val actor = campaignDirector(failing, CampaignVerb.CONFIRM, on) { _, _ -> reply.toByteArray() }
        assertThrows(IllegalStateException::class.java) { actor.propose(StoryRole.TACTIC, scene) }
        assertTrue(attempts == 1)
    }
}
