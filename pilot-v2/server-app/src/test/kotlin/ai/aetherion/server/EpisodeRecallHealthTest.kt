package ai.aetherion.server

import ai.aetherion.domain.CampaignId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions

internal class EpisodeRecallHealthTest {
    private val line = HeroLine("p1", MoveKind.FREE, null, "Private player question")
    private val history = listOf(Exchange(line, Narration(NarrationKind.SCENE, "Private reply", "Private development")))
    private val artifacts = listOf(
        "sqlite-vec/0.1.9/linux-x86_64/vec0.so",
        "minilm-e8f8c21/cpu/bin/python",
        "minilm-e8f8c21/model.onnx",
        "minilm-e8f8c21/tokenizer.json",
    )

    @Test
    fun emptyHistoryIsOrdinaryEvenWithoutRuntimeAndDoesNotCreateAnIndex() {
        val root = Files.createTempDirectory("aetherion-recall-health-empty-")
        val issues = mutableListOf<EpisodeRecallIssue>()
        val recall = LocalEpisodeRecall(root, root.resolve("absent"), issues::add)
        assertEquals(emptyList<Exchange>(), recall.search(CampaignId("table"), line, emptyList()))
        assertTrue(issues.isEmpty())
        assertFalse(Files.exists(root.resolve("episode-index.sqlite")))
    }

    @Test
    fun missingRuntimeComponentsHaveDistinctSafeDiagnosticsWithoutCreatingAnIndex() {
        val reasons = listOf(
            EpisodeRecallIssue.VECTOR_LIBRARY_UNAVAILABLE,
            EpisodeRecallIssue.PYTHON_UNAVAILABLE,
            EpisodeRecallIssue.MODEL_UNAVAILABLE,
            EpisodeRecallIssue.TOKENIZER_UNAVAILABLE,
        )
        artifacts.zip(reasons).forEach { (missing, reason) ->
            val root = runtime(artifacts.filterNot { it == missing })
            val issues = mutableListOf<EpisodeRecallIssue>()
            val recall = LocalEpisodeRecall(root, root, issues::add)
            assertEquals(emptyList<Exchange>(), recall.search(CampaignId("private-game"), line, history))
            assertEquals(listOf(reason), issues)
            assertEquals("EPISODE_RECALL status=DEGRADED reason=${reason.name}", issues.single().diagnostic())
            assertFalse(Files.exists(root.resolve("episode-index.sqlite")))
        }
    }

    @Test
    fun presentButNonExecutablePythonIsUnavailable() {
        val root = runtime(artifacts)
        Files.setPosixFilePermissions(root.resolve(artifacts[1]), PosixFilePermissions.fromString("rw-------"))
        val issues = mutableListOf<EpisodeRecallIssue>()
        val recall = LocalEpisodeRecall(root, root, issues::add)
        assertEquals(emptyList<Exchange>(), recall.search(CampaignId("table"), line, history))
        assertEquals(listOf(EpisodeRecallIssue.PYTHON_UNAVAILABLE), issues)
    }

    @Test
    fun invalidLibraryReportsSearchFailureAndPreservesTheAdapterException() {
        val root = runtime(artifacts)
        val issues = mutableListOf<EpisodeRecallIssue>()
        val recall = LocalEpisodeRecall(root, root, issues::add)
        assertThrows(IllegalArgumentException::class.java) {
            recall.search(CampaignId("private-game"), line, history)
        }
        assertEquals(listOf(EpisodeRecallIssue.SEARCH_FAILED), issues)
        assertEquals("EPISODE_RECALL status=DEGRADED reason=SEARCH_FAILED", issues.single().diagnostic())
        assertFalse(Files.exists(root.resolve("episode-index.sqlite")))
    }

    private fun runtime(present: List<String>): Path {
        val root = Files.createTempDirectory("aetherion-recall-health-runtime-")
        present.forEach { name ->
            val file = root.resolve(name)
            Files.createDirectories(file.parent)
            Files.writeString(file, "Private fixture artifact, never executable model code")
            if (name == artifacts[1]) Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rwx------"))
        }
        return root
    }
}
