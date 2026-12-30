package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions

internal class JevServerTest {
    private val gm = StoryPort { _, context -> context }
    private val scene = """{"current":null,"battle":{"next":"npc","reaction":false,"ended":false,"distance":5,
        "legal":["STRIKE","RETREAT"]}}"""
    private val token = "sk-or-v1-" + "x".repeat(48)

    private fun privateFile(file: Path, value: String): Path =
        Files.setPosixFilePermissions(Files.writeString(file, value), PosixFilePermissions.fromString("rw-------"))

    @Test
    fun rereadsSwitchAndFallsBackAfterProviderError(@TempDir dir: Path) {
        val key = privateFile(dir.resolve("game.key"), token)
        val config = dir.resolve("game.json")
        val enabled = """{"enabled":true,"model":"$JEV_MODEL","keyFile":"$key"}"""
        val off = """{"enabled":false}"""
        var calls = 0
        val port = campaignDirector(gm, CampaignVerb.NPC_STEP, config.toString()) { secret, _ ->
            assertEquals(token, secret)
            calls++
            throw java.io.IOException("provider refused")
        }
        for (value in listOf(off, enabled, off, enabled)) {
            privateFile(config, value)
            assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        }
        assertEquals(2, calls)
    }

    @Test
    fun refuseNonPrivateFilesAlternateDestinationsAndInvalidConfig(@TempDir dir: Path) {
        val key = privateFile(dir.resolve("game.key"), token)
        val config = dir.resolve("game.json")
        val enabled = """{"enabled":true,"model":"$JEV_MODEL","keyFile":"$key"}"""
        val link = Files.createSymbolicLink(dir.resolve("alias"), key)
        val port = campaignDirector(gm, CampaignVerb.NPC_STEP, config.toString()) { _, _ -> throw AssertionError() }
        val bad = listOf(
            enabled.replace(JEV_MODEL, "another"),
            enabled.replace("true", "\"true\""),
            enabled.replace("$key", "relative"),
            enabled.replace("$key", "$link"),
            enabled.replaceFirst("{", """{"url":"elsewhere","""),
            enabled + enabled,
            "{",
        )
        assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        for (value in bad) {
            privateFile(config, value)
            assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        }
        privateFile(config, enabled)
        Files.setPosixFilePermissions(key, PosixFilePermissions.fromString("rw-r--r--"))
        assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        privateFile(key, "not a key")
        assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
    }

    @Test
    fun noImplicitDiscoveryOrOtherCommands() {
        for (verb in CampaignVerb.entries.filter { it != CampaignVerb.NPC_STEP } + null) {
            assertSame(gm, campaignDirector(gm, verb, "/unreachable"))
        }
        assertSame(gm, campaignDirector(gm, CampaignVerb.NPC_STEP, null))
    }
}
