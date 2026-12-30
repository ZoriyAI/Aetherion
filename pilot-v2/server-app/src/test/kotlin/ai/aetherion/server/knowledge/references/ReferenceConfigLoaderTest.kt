package ai.aetherion.server

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

internal class ReferenceConfigLoaderTest {
    private val directory = Files.createTempDirectory("aetherion-reference-config-")
    private val mapper = ObjectMapper()
    private val safe = """{"schemaVersion":1,"enabled":true,"mode":"LOCAL_ONLY","edition":"srd-2024",
        "license":"CC-BY-4.0","readOnly":true,"provider":"local-srd-sqlite"}"""

    @Test
    fun absentOrBlankPathDisablesWithoutFileAccess() {
        for (path in listOf(null, "", " ", "\t\n")) assertFalse(ReferenceConfigLoader.enabled(path))
    }

    @Test
    fun onlyCompleteSafeProfileEnablesAndExplicitDisableIsAccepted() {
        assertTrue(ReferenceConfigLoader.enabled(config(safe)))
        assertFalse(ReferenceConfigLoader.enabled(config("""{"enabled":false}""")))
        assertFalse(ReferenceConfigLoader.enabled(config(safe.replace("\"enabled\":true", "\"enabled\":false"))))
    }

    @Test
    fun packagedExampleHasTheAcceptedProfile() {
        val example = Path.of(System.getProperty("aetherion.root"), "examples/reference-local.json")
        assertTrue(ReferenceConfigLoader.enabled(example.toString()))
    }

    @Test
    fun everyEnabledFieldIsRequired() {
        for (field in mapper.readTree(safe).fieldNames().asSequence().toList()) {
            val candidate = mapper.readTree(safe).deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>()
            candidate.remove(field)
            rejected(config(candidate.toString()))
        }
        rejected(config("""{"enabled":true}"""))
    }

    @Test
    fun rejectsWrongTypesAndEditionLicenseOrCapabilityChanges() {
        val invalid = listOf(
            safe.replace("\"schemaVersion\":1", "\"schemaVersion\":2"),
            safe.replace("\"schemaVersion\":1", "\"schemaVersion\":\"1\""),
            safe.replace("\"enabled\":true", "\"enabled\":\"true\""),
            safe.replace("\"enabled\":true", "\"enabled\":1"),
            safe.replace("LOCAL_ONLY", "REMOTE"),
            safe.replace("srd-2024", "srd-2014"),
            safe.replace("CC-BY-4.0", "OGL-1.0a"),
            safe.replace("\"readOnly\":true", "\"readOnly\":false"),
            safe.replace("local-srd-sqlite", "mcp-stdio"),
        )
        for (value in invalid) rejected(config(value))
    }

    @Test
    fun rejectsUnknownKeysEvenWhenDisabled() {
        for (field in listOf("url", "command", "mcp", "providers", "allow2014Fallback", "consumers", "unexpected")) {
            for (profile in listOf(safe, """{"enabled":false}""")) {
                rejected(config(profile.replaceFirst("{", """{"$field":"untrusted-private-value",""")))
            }
        }
    }

    @Test
    fun rejectsMalformedDuplicateTrailingOrNonObjectJson() {
        val invalid = listOf(
            "", " ", "{", "null", "[]", "true", "{}", "\"private-value\"",
            safe + "{}", safe + "true", """{"enabled":false,"enabled":false}""",
            safe.replaceFirst("{", """{"enabled":false,"""),
            """{"enabled":false,}""", """{/*comment*/"enabled":false}""",
        )
        for (value in invalid) rejected(config(value))
    }

    @Test
    fun rejectsOversizedDeepLongStringLongNumberAndInvalidUtf8() {
        val malformed = listOf(
            " ".repeat(4097),
            "[".repeat(5) + "0" + "]".repeat(5),
            """{"enabled":false,"private":"${"x".repeat(129)}"}""",
            """{"enabled":false,"private":123456789}""",
        )
        for (value in malformed) rejected(config(value))
        val invalidUtf8 = Files.createTempFile(directory, "invalid-", ".json")
        Files.write(invalidUtf8, byteArrayOf(0xC3.toByte(), 0x28))
        rejected(invalidUtf8.toString())
    }

    @Test
    fun rejectsRelativeMissingDirectoryAndSymbolicPaths() {
        val file = Path.of(config(safe))
        rejected("relative-reference.json")
        rejected(directory.resolve("missing-private-name.json").toString())
        rejected(directory.toString())
        rejected(Files.createSymbolicLink(directory.resolve("alias.json"), file).toString())
        val alias = Files.createSymbolicLink(directory.resolve("alias-dir"), directory)
        rejected(alias.resolve(file.fileName).toString())
    }

    private fun config(value: String): String = Files.writeString(Files.createTempFile(directory, "config-", ".json"), value).toString()

    private fun rejected(path: String) {
        val error = assertThrows(IllegalArgumentException::class.java) { ReferenceConfigLoader.enabled(path) }
        assertEquals("Invalid reference configuration", error.message)
        assertNull(error.cause)
    }
}
