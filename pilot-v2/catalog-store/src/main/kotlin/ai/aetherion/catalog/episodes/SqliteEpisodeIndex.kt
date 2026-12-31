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
import java.sql.ResultSet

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
            val scope = EpisodeScope(campaign.raw, observer.raw, model)
            val ids = visible.distinct()
            val lookup = EpisodeCandidateQueries(db, scope)
            val missing = lookup.missing(ids)
            val vectors = embed(missing)
            require(vectors.size == missing.size + 1)
            val query = encode(vectors.first())
            db.autoCommit = false
            db.store(scope, missing, vectors)
            val matches = lookup.rank(ids, query)
            db.commit()
            matches.sortedBy { it.second }.take(2).map { it.first }
        }
    }

    private fun Connection.store(scope: EpisodeScope, missing: List<Sha256>, vectors: List<FloatArray>) {
        prepareStatement("INSERT OR IGNORE INTO episodes VALUES(?,?,?,?,?)").use { write ->
            missing.forEachIndexed { i, key ->
                scope.bind(write, key).setBytes(5, encode(vectors[i + 1]))
                write.addBatch()
            }
            if (missing.isNotEmpty()) write.executeBatch()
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
    }
}

private data class EpisodeScope(val campaign: String, val observer: String, val model: String) {
    fun bind(stmt: PreparedStatement) = stmt.apply {
        setString(1, campaign)
        setString(2, observer)
        setString(3, model)
    }

    fun bind(stmt: PreparedStatement, key: Sha256) = bind(stmt).apply { setString(4, key.raw) }
}

/**
 * Bounds JDBC crossings with parameterized allow-list batches, without widening the observer's scope.
 * Database row order is discarded: misses and equal-distance candidates retain distinct input order.
 */
private class EpisodeCandidateQueries(private val db: Connection, private val scope: EpisodeScope) {
    fun missing(ids: List<Sha256>): List<Sha256> {
        val present = mutableSetOf<Sha256>()
        ids.chunked(BATCH_SIZE).forEach { batch ->
            db.prepareStatement("SELECT digest FROM episodes WHERE ${where(batch)}").use { stmt ->
                bind(stmt, batch)
                readPresent(stmt, present)
            }
        }
        return ids.filterNot { it in present }
    }

    fun rank(ids: List<Sha256>, query: ByteArray): List<Pair<Sha256, Double>> {
        val distances = mutableMapOf<Sha256, Double?>()
        ids.chunked(BATCH_SIZE).forEach { batch ->
            val sql = "SELECT digest, vec_distance_cosine(vector, ?${batch.size + 4}) FROM episodes WHERE ${where(batch)}"
            db.prepareStatement(sql).use { stmt ->
                bind(stmt, batch).setBytes(batch.size + 4, query)
                readDistances(stmt, distances)
            }
        }
        check(distances.keys.containsAll(ids))
        return ids.mapNotNull { key -> distances[key]?.takeIf { it in -0.00001..0.65 }?.let { key to it } }
    }

    private fun readPresent(stmt: PreparedStatement, present: MutableSet<Sha256>) {
        stmt.executeQuery().use { rows -> while (rows.next()) present += Sha256(rows.getString(1)) }
    }

    private fun readDistances(stmt: PreparedStatement, distances: MutableMap<Sha256, Double?>) {
        stmt.executeQuery().use { rows ->
            while (rows.next()) {
                val key = Sha256(rows.getString(1))
                distances[key] = rows.cosineDistance()
            }
        }
    }

    private fun ResultSet.cosineDistance(): Double? {
        val distance = getDouble(2)
        return if (wasNull()) null else distance
    }

    private fun bind(stmt: PreparedStatement, batch: List<Sha256>) = scope.bind(stmt).apply {
        batch.forEachIndexed { i, key -> setString(i + 4, key.raw) }
    }

    private fun where(batch: List<Sha256>): String {
        val parameters = batch.indices.joinToString(",") { "?${it + 4}" }
        return "campaign=?1 AND observer=?2 AND model=?3 AND digest IN ($parameters)"
    }

    private companion object {
        const val BATCH_SIZE = 256
    }
}
