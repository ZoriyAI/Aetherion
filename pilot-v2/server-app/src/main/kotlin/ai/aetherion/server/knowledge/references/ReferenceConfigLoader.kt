package ai.aetherion.server

import com.fasterxml.jackson.core.JsonFactory
import com.fasterxml.jackson.core.StreamReadConstraints
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.ObjectMapper
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SchemaValidatorsConfig
import com.networknt.schema.SpecVersion
import java.io.IOException
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path

/** Phase 0 admits only explicit, read-only local SRD advice (ADR-0068). */
internal object ReferenceConfigLoader {
    private const val MAX_BYTES = 4096
    private const val INVALID = "Invalid reference configuration"
    private val mapper = ObjectMapper(
        JsonFactory.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .streamReadConstraints(
                StreamReadConstraints.builder().maxNestingDepth(4).maxStringLength(128).maxNumberLength(8).build(),
            ).build(),
    ).enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
    private val schema by lazy {
        requireNotNull(javaClass.getResourceAsStream("/configs/reference-config.schema.json")).use {
            JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012)
                .getSchema(it, SchemaValidatorsConfig.builder().typeLoose(false).build())
        }
    }

    fun enabled(path: String? = System.getenv("AETHERION_REFERENCE_CONFIG")): Boolean {
        if (path.isNullOrBlank()) return false
        return try {
            val node = mapper.readTree(localFile(path))
            require(node != null && node.isObject && schema.validate(node).isEmpty())
            node["enabled"].booleanValue()
        } catch (_: IOException) {
            throw IllegalArgumentException(INVALID)
        } catch (_: IllegalArgumentException) {
            throw IllegalArgumentException(INVALID)
        } catch (_: SecurityException) {
            throw IllegalArgumentException(INVALID)
        }
    }

    internal fun localFile(path: String): ByteArray {
        val file = Path.of(path)
        require(file.isAbsolute && file == file.normalize())
        var current = file.root
        for (part in file) {
            current = current.resolve(part)
            require(!Files.isSymbolicLink(current))
        }
        require(Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS))
        val bytes = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS).use { it.readNBytes(MAX_BYTES + 1) }
        require(bytes.size in 1..MAX_BYTES)
        return bytes
    }
}
