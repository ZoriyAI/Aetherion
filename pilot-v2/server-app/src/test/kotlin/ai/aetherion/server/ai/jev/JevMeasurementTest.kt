package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions

internal class JevMeasurementTest {
    @Test
    fun aMixedBatchCountsOnlyTheNoulQuestionsWithoutLoggingTheChosenTopic() {
        val logs = mutableListOf<String>()
        val meter = JevMeasurement(true, { 0L }, logs::add)
        val response = """{"answers":{"one":{"type":"noul","noul":0.1},"two":{"type":"choice","choice":"secret-topic"}}}"""
        meter.transport { start ->
            start()
            response.toByteArray()
        }
        assertTrue(logs.single().endsWith("noulAnswers=1"))
        assertTrue("secret-topic" !in logs.single())
    }

    @Test
    fun frozenResponseShapeProducesOnlyBoundedAccounting() {
        val logs = mutableListOf<String>()
        val times = listOf(900_000_000L, 912_900_000L).iterator()
        val measurement = JevMeasurement(true, { times.next() }, logs::add)
        val raw = """{"id":"private-id","provider":"private-provider","usage":
            {"input_tokens":594,"output_tokens":72,"cost":1.2474e-5,"cost_details":{"other":99}},
            "answers":{"private-question":{"type":"noul","noul":0.9},"another":{"type":"noul","noul":0.55}}}""".toByteArray()
        assertSame(
            raw,
            measurement.transport { started ->
                started()
                raw
            },
        )
        assertEquals(
            listOf("JEV_METRIC calls=1 outcome=success latencyMs=12 inputTokens=594 outputTokens=72 cost=0.000012474 noulAnswers=2"),
            logs,
        )
    }

    @Test
    fun malformedOrMissingUsageStaysUnknownAndNeverChangesResponse() {
        val usages = listOf(
            "null",
            "[]",
            "{}",
            """{"input_tokens":-1,"output_tokens":1.5,"cost":-0.1}""",
            """{"input_tokens":"1\nsecret","output_tokens":1000000001,"cost":"0\nJEV_METRIC"}""",
            """{"cost":1e-500}""",
            """{"input_tokens":9223372036854775808,"output_tokens":null,"cost":1e100000}""",
        )
        for (usage in usages) {
            val logs = mutableListOf<String>()
            val raw = """{"usage":$usage,"answers":{"x":{"type":"unknown\nsecret"}}}""".toByteArray()
            assertSame(
                raw,
                JevMeasurement(true, { 0L }, logs::add).transport { started ->
                    started()
                    raw
                },
            )
            assertEquals(
                listOf("JEV_METRIC calls=1 outcome=success latencyMs=0 inputTokens=null outputTokens=null cost=null noulAnswers=null"),
                logs,
            )
        }
    }

    @Test
    fun realZerosAreKnownAndMalformedResponseIsTransportSuccess() {
        val logs = mutableListOf<String>()
        val meter = JevMeasurement(true, { 0L }, logs::add)
        for (response in listOf("{", """{"usage":{"input_tokens":0,"output_tokens":0,"cost":0},"answers":{}}""")) {
            meter.transport { started ->
                started()
                response.toByteArray()
            }
        }
        assertTrue(logs[0].endsWith("inputTokens=null outputTokens=null cost=null noulAnswers=null"))
        assertTrue(logs[1].endsWith("inputTokens=0 outputTokens=0 cost=0 noulAnswers=0"))
    }

    @Test
    fun aTypeNameAloneDoesNotProveAUsableNoul() {
        val logs = mutableListOf<String>()
        val meter = JevMeasurement(true, { 0L }, logs::add)
        for (value in listOf("null", "{}", "1.000000000000000001", "-1e-500", "\"0.8\"")) {
            val raw = """{"answers":{"x":{"type":"noul","noul":$value}}}""".toByteArray()
            meter.transport { started ->
                started()
                raw
            }
            assertTrue(logs.last().endsWith("noulAnswers=null"))
        }
    }
}

internal class JevTransportFailureTest {
    @Test
    fun failureCountsOnceWithoutExceptionText() {
        val logs = mutableListOf<String>()
        val failure = IOException("secret-provider-message")
        val meter = JevMeasurement(true, { 1L }, logs::add)
        assertSame(
            failure,
            assertThrows(IOException::class.java) {
                meter.transport { started ->
                    started()
                    throw failure
                }
            },
        )
        assertEquals(
            listOf(
                "JEV_METRIC calls=1 outcome=transport_failure latencyMs=0 inputTokens=null outputTokens=null cost=null noulAnswers=null",
            ),
            logs,
        )
    }

    @Test
    fun sinkCannotBreakTransport() {
        val failure = IOException("secret-provider-message")
        val broken = JevMeasurement(true, { 0L }) { throw IllegalStateException("sink broken") }
        val raw = byteArrayOf(1)
        assertSame(
            raw,
            broken.transport { started ->
                started()
                raw
            },
        )
        assertSame(
            failure,
            assertThrows(IOException::class.java) {
                broken.transport { started ->
                    started()
                    throw failure
                }
            },
        )
    }

    @Test
    fun noStartAndDisabledMetricsDoNotInventCalls() {
        val logs = mutableListOf<String>()
        JevMeasurement(true, { error("no clock before send") }, logs::add).transport { byteArrayOf() }
        JevMeasurement(false, { error("disabled clock") }, logs::add).transport { started ->
            started()
            byteArrayOf()
        }
        assertEquals(emptyList<String>(), logs)
    }
}

internal class JevMeasurementWiringTest {
    private val gm = StoryPort { _, context -> context }
    private val scene = """{"current":null,"battle":{"next":"npc","reaction":false,"ended":false,
        "distance":5,"legal":["STRIKE","RETREAT"]}}"""

    @Test
    fun configErrorsOffAndNonCandidateCallsHaveNoTransportMetric(@TempDir dir: Path) {
        val logs = mutableListOf<String>()
        val meter = JevMeasurement(true, { 0L }, logs::add)
        val config = dir.resolve("config.json")
        val port = campaignDirector(gm, CampaignVerb.NPC_STEP, config.toString(), meter) { _, _ -> error("must not send") }
        assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        for (text in listOf("{", """{"enabled":false}""")) {
            writePrivate(config, text)
            assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        }
        assertSame(gm, campaignDirector(gm, CampaignVerb.NPC_STEP, null, meter))
        assertSame(gm, campaignDirector(gm, null, config.toString(), meter))
        assertEquals(scene, port.propose(StoryRole.ARCHITECT, scene))
        assertEquals(emptyList<String>(), logs)
    }

    @Test
    fun actualSendAttemptEmitsExactlyOneFailureWithoutRetry(@TempDir dir: Path) {
        val logs = mutableListOf<String>()
        val key = writePrivate(dir.resolve("key"), "sk-or-v1-" + "x".repeat(48))
        val config = writePrivate(dir.resolve("config.json"), """{"enabled":true,"model":"$JEV_MODEL","keyFile":"$key"}""")
        var calls = 0
        val port = campaignDirector(gm, CampaignVerb.NPC_STEP, config.toString(), JevMeasurement(true, { 0L }, logs::add)) { _, _ ->
            calls++
            throw IOException("secret")
        }
        assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        assertEquals(1, calls)
        assertEquals(1, logs.size)
        assertTrue(logs.single().contains("calls=1 outcome=transport_failure"))
        port.propose(StoryRole.TACTIC, scene.replace("\"STRIKE\",\"RETREAT\"", "\"STRIKE\""))
        assertEquals(1, calls)
        assertEquals(1, logs.size)
    }

    private fun writePrivate(file: Path, value: String): Path =
        Files.setPosixFilePermissions(Files.writeString(file, value), PosixFilePermissions.fromString("rw-------"))
}
