package ai.aetherion.server

import ai.aetherion.catalog.SqliteEpisodeIndex
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.Sha256
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

internal fun interface EpisodeRecall {
    fun search(id: CampaignId, line: HeroLine, publicHistory: List<Exchange>): List<Exchange>
}

/** Local operator diagnostics only: never include paths, identifiers, text or exception messages. */
internal enum class EpisodeRecallIssue {
    VECTOR_LIBRARY_UNAVAILABLE,
    PYTHON_UNAVAILABLE,
    MODEL_UNAVAILABLE,
    TOKENIZER_UNAVAILABLE,
    SEARCH_FAILED,
    ;

    fun diagnostic() = "EPISODE_RECALL status=DEGRADED reason=$name"
}

internal class LocalEpisodeRecall(
    directory: Path,
    private val home: Path = Path.of(System.getProperty("user.home"), ".local/share/Aetherion/pilot-v2"),
    private val reportDegradation: (EpisodeRecallIssue) -> Unit = { System.err.println(it.diagnostic()) },
) : EpisodeRecall {
    private val model = home.resolve("minilm-e8f8c21")
    private val library = home.resolve("sqlite-vec/0.1.9/linux-x86_64/vec0.so")
    private val index = SqliteEpisodeIndex(directory.resolve("episode-index.sqlite"), library)

    override fun search(id: CampaignId, line: HeroLine, publicHistory: List<Exchange>): List<Exchange> {
        if (publicHistory.isEmpty()) return emptyList()
        val missing = unavailableRuntime()
        if (missing != null) {
            reportDegradation(missing)
            return emptyList()
        }
        return try {
            recall(id, line, publicHistory)
        } catch (failure: Exception) {
            reportDegradation(EpisodeRecallIssue.SEARCH_FAILED)
            throw failure
        }
    }

    private fun unavailableRuntime(): EpisodeRecallIssue? = when {
        !readable(library) -> EpisodeRecallIssue.VECTOR_LIBRARY_UNAVAILABLE
        !readable(model.resolve("cpu/bin/python")) || !Files.isExecutable(model.resolve("cpu/bin/python")) ->
            EpisodeRecallIssue.PYTHON_UNAVAILABLE
        !readable(model.resolve("model.onnx")) -> EpisodeRecallIssue.MODEL_UNAVAILABLE
        !readable(model.resolve("tokenizer.json")) -> EpisodeRecallIssue.TOKENIZER_UNAVAILABLE
        else -> null
    }

    private fun readable(path: Path) = Files.isRegularFile(path) && Files.isReadable(path)

    private fun recall(id: CampaignId, line: HeroLine, publicHistory: List<Exchange>): List<Exchange> {
        val sources = publicHistory.takeLast(4096).associateBy {
            val bytes = MessageDigest.getInstance("SHA-256").digest(trialJson.writeValueAsBytes(it))
            Sha256(HexFormat.of().formatHex(bytes))
        }
        val keys = index.nearest(id, ActorId(line.seat), "e8f8c21-q8-mean128-v1", sources.keys.toList()) { missing ->
            embed(
                listOf(line.words) + missing.map {
                    val scene = sources.getValue(it)
                    "${scene.hero.words} ${scene.gm.reply} ${scene.gm.development}"
                },
            )
        }
        return keys.map(sources::getValue)
    }

    private fun embed(lines: List<String>): List<FloatArray> {
        val code = requireNotNull(javaClass.getResource("/episode_vectors.py")).readText()
        val worker = ProcessBuilder(model.resolve("cpu/bin/python").toString(), "-I", "-B", "-c", code, model.toString())
        worker.environment().apply {
            clear()
            put("OMP_NUM_THREADS", "2")
            put("OPENBLAS_NUM_THREADS", "1")
            put("TOKENIZERS_PARALLELISM", "false")
        }
        val process = worker.redirectError(ProcessBuilder.Redirect.DISCARD).start()
        val size = lines.size * 384 * Float.SIZE_BYTES
        try {
            val bytes = CompletableFuture.supplyAsync {
                process.outputStream.use { it.write(trialJson.writeValueAsBytes(lines)) }
                process.inputStream.use { it.readNBytes(size + 1) }
            }
            check(process.waitFor(25, TimeUnit.SECONDS) && process.exitValue() == 0)
            val result = bytes.get(2, TimeUnit.SECONDS)
            check(result.size == size)
            val buffer = ByteBuffer.wrap(result).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            return lines.map { FloatArray(384).also { buffer.get(it) } }
        } finally {
            if (process.isAlive) process.destroyForcibly()
        }
    }
}
