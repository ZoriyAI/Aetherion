package ai.aetherion.catalog

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

/** Native integration: configure aetherion.test.vecLibrary when the verified local runtime is elsewhere. */
class SqliteEpisodeIndexTest {
    @Test
    fun `4096 allowed entries keep embed order and warm lookup has no misses`() = withEpisodeIndex { index, _ ->
        val visible = (4096 downTo 1).map(::digest)
        assertEquals(
            visible.take(2),
            index.lookup(visible) { missing ->
                assertEquals(visible, missing)
                listOf(vector()) + missing.map { vector() }
            },
        )
        assertEquals(
            visible.take(2),
            index.lookup(visible) { missing ->
                assertEquals(emptyList<Sha256>(), missing)
                listOf(vector())
            },
        )
    }

    @Test
    fun `ties across batches follow distinct input order rather than database order`() = withEpisodeIndex { index, _ ->
        val visible = (600 downTo 1).map(::digest)
        val winners = setOf(visible[255], visible[256], visible[512])
        index.lookup(visible) { missing -> listOf(vector()) + missing.map { if (it in winners) vector() else vector(false) } }
        assertEquals(listOf(visible[255], visible[256]), index.lookup(visible) { listOf(vector()) })
        val reordered = listOf(visible[512], visible[256]) + visible
        assertEquals(
            listOf(visible[512], visible[256]),
            index.lookup(reordered) { missing ->
                assertEquals(emptyList<Sha256>(), missing)
                listOf(vector())
            },
        )
    }

    @Test
    fun `mixed hits misses and repeated keys preserve embedding correspondence`() = withEpisodeIndex { index, _ ->
        index.lookup(listOf(digest(2), digest(4))) { missing -> listOf(vector()) + missing.map { vector(false) } }
        val visible = listOf(4, 5, 2, 3, 5, 1, 4).map(::digest)
        assertEquals(
            listOf(digest(5), digest(3)),
            index.lookup(visible) { missing ->
                assertEquals(listOf(5, 3, 1).map(::digest), missing)
                listOf(vector()) + missing.map { vector() }
            },
        )
    }

    @Test
    fun `hidden foreign actor campaign and model vectors never enter scoring or cache hits`() = withEpisodeIndex { index, path ->
        index.lookup(listOf(digest(1))) { listOf(vector(), vector()) }
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { db ->
            db.createStatement().use { it.execute("PRAGMA journal_mode=PERSIST") }
            db.prepareStatement("INSERT INTO episodes VALUES(?,?,?,?,?)").use { stmt ->
                listOf(
                    listOf("campaign", "seat", "model", digest(99).raw),
                    listOf("foreign", "seat", "model", digest(2).raw),
                    listOf("campaign", "foreign", "model", digest(2).raw),
                    listOf("campaign", "seat", "foreign", digest(2).raw),
                ).forEach { scope ->
                    scope.forEachIndexed { i, value -> stmt.setString(i + 1, value) }
                    // Legal table length, deliberately not a vector: any accidental scoring must fail.
                    stmt.setString(5, "x".repeat(1536))
                    stmt.addBatch()
                }
                stmt.executeBatch()
            }
        }
        assertEquals(
            listOf(digest(1), digest(2)),
            index.lookup(listOf(digest(1), digest(2))) { missing ->
                assertEquals(listOf(digest(2)), missing)
                listOf(vector(), vector())
            },
        )
    }

    @Test
    fun `SQL failure is explicit and retry succeeds after rejected embedding`() = withEpisodeIndex { index, path ->
        assertThrows(IllegalArgumentException::class.java) {
            index.lookup(listOf(digest(1))) { emptyList() }
        }
        assertEquals(
            listOf(digest(1)),
            index.lookup(listOf(digest(1))) { missing ->
                assertEquals(listOf(digest(1)), missing)
                listOf(vector(), vector())
            },
        )
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { db ->
            db.createStatement().use { it.execute("PRAGMA journal_mode=PERSIST") }
            db.prepareStatement("UPDATE episodes SET vector=? WHERE digest=?").use { stmt ->
                stmt.setString(1, "x".repeat(1536))
                stmt.setString(2, digest(1).raw)
                stmt.executeUpdate()
            }
        }
        assertThrows(StorageFailure.Unavailable::class.java) {
            index.lookup(listOf(digest(1))) { listOf(vector()) }
        }
    }
}

private fun withEpisodeIndex(action: (SqliteEpisodeIndex, Path) -> Unit) {
    val library = System.getProperty("aetherion.test.vecLibrary")?.let(Path::of)
        ?: Path.of(System.getProperty("user.home"), ".local/share/Aetherion/pilot-v2/sqlite-vec/0.1.9/linux-x86_64/vec0.so")
    assumeTrue(Files.isRegularFile(library), "Verified sqlite-vec 0.1.9 runtime is required for native episode integration")
    val path = Files.createTempDirectory("aetherion-episode-batches-").resolve("episodes.sqlite")
    action(SqliteEpisodeIndex(path, library), path)
}

private fun SqliteEpisodeIndex.lookup(visible: List<Sha256>, embed: (List<Sha256>) -> List<FloatArray>) =
    nearest(CampaignId("campaign"), ActorId("seat"), "model", visible, embed)

private fun digest(value: Int) = Sha256(value.toString(16).padStart(64, '0'))

private fun vector(near: Boolean = true) = FloatArray(384).apply { this[if (near) 0 else 1] = 1f }
