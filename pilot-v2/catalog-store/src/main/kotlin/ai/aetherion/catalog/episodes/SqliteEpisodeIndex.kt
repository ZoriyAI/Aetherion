package ai.aetherion.catalog

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.Sha256
import org.sqlite.SQLiteConnection
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager
import java.sql.PreparedStatement

/** Rebuildable numeric cache. Only an observer's current allow-list participates in ranking. */
class SqliteEpisodeIndex(private val path: Path, private val library: Path) {
    fun nearest(
        campaign: CampaignId,
        observer: ActorId,
        model: String,
        visible: List<Sha256>,
        embed: (List<Sha256>) -> List<FloatArray>,
    ): List<Sha256> = storageOperation("Episode lookup") {
        require(visible.size in 1..4096 && model.isNotBlank())
        require(!Files.isSymbolicLink(path) && library.isAbsolute && !Files.isSymbolicLink(library))
        require(fileHash(library) == binaryHash)
        DriverManager.getConnection("jdbc:sqlite:${path.toAbsolutePath().toUri()}").use { db ->
            db.configureSafety()
            db.loadVectorFunctions()
            val scope = Scope(campaign.raw, observer.raw, model)
            val ids = visible.distinct()
            val missing = db.prepareStatement("SELECT 1 FROM episodes WHERE $WHERE_KEY").use { check ->
                ids.filterNot { key -> scope.bind(check, key).executeQuery().use { it.next() } }
            }
            val vectors = embed(missing)
            require(vectors.size == missing.size + 1)
            val query = encode(vectors.first())
            db.autoCommit = false
            db.store(scope, missing, vectors)
            val matches = db.rank(scope, ids, query)
            db.commit()
            matches.sortedBy { it.second }.take(2).map { it.first }
        }
    }

    private fun Connection.store(scope: Scope, missing: List<Sha256>, vectors: List<FloatArray>) {
        prepareStatement("INSERT OR IGNORE INTO episodes VALUES(?,?,?,?,?)").use { write ->
            missing.forEachIndexed { i, key ->
                scope.bind(write, key).setBytes(5, encode(vectors[i + 1]))
                write.addBatch()
            }
            if (missing.isNotEmpty()) write.executeBatch()
        }
    }

    private fun Connection.rank(scope: Scope, ids: List<Sha256>, query: ByteArray): List<Pair<Sha256, Double>> =
        prepareStatement("SELECT vec_distance_cosine(vector, ?5) FROM episodes WHERE $WHERE_KEY").use { stmt ->
            ids.mapNotNull { key ->
                scope.bind(stmt, key).setBytes(5, query)
                stmt.executeQuery().use { row ->
                    check(row.next())
                    val distance = row.getDouble(1)
                    if (!row.wasNull() && distance in -0.00001..0.65) key to distance else null
                }
            }
        }

    private data class Scope(val campaign: String, val observer: String, val model: String) {
        fun bind(stmt: PreparedStatement, key: Sha256) = stmt.apply {
            setString(1, campaign)
            setString(2, observer)
            setString(3, model)
            setString(4, key.raw)
        }
    }

    private fun Connection.loadVectorFunctions() {
        val driver = unwrap(SQLiteConnection::class.java).database
        check(driver.enable_load_extension(true) == 0)
        try {
            prepareStatement("SELECT load_extension(?)").use {
                it.setString(1, library.toString())
                it.execute()
            }
        } finally {
            check(driver.enable_load_extension(false) == 0)
        }
        createStatement().use { stmt ->
            stmt.executeQuery("SELECT vec_version()").use { check(it.next() && it.getString(1) == "v0.1.9") }
            stmt.execute("PRAGMA journal_mode=PERSIST")
            stmt.execute("PRAGMA temp_store=MEMORY")
            stmt.execute(
                """
                CREATE TABLE IF NOT EXISTS episodes(
                    campaign TEXT, observer TEXT, model TEXT, digest TEXT, vector BLOB NOT NULL CHECK(length(vector)=1536),
                    PRIMARY KEY(campaign, observer, model, digest)
                ) WITHOUT ROWID
                """.trimIndent(),
            )
        }
    }

    private fun encode(vector: FloatArray): ByteArray {
        require(vector.size == 384 && vector.all { it.isFinite() } && vector.any { it != 0f })
        val bytes = ByteBuffer.allocate(vector.size * Float.SIZE_BYTES).order(ByteOrder.LITTLE_ENDIAN)
        bytes.asFloatBuffer().put(vector)
        return bytes.array()
    }

    private companion object {
        val binaryHash = Sha256("5923730861b86c707cca5602b5f91092f9e52a46706dbc6e269fd4bb9c4498e8")
        const val WHERE_KEY = "campaign=?1 AND observer=?2 AND model=?3 AND digest=?4"
    }
}
