package ai.aetherion.catalog

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.SpellCastTiming
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.SpellRange
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager
import java.sql.ResultSet
import java.sql.SQLException

/** Independent expectations protect the frozen source-to-prototype transition and fail-closed packaged storage. */
class PrototypeLibraryTest {
    private val fixture = PrototypeSnapshotFixture()
    private val bytes = fixture.bytes
    private val pin = fixture.pin

    @Test
    fun approvedRowsRetainOrderAndSourceIngredients() {
        val spells = PrototypeLibrary.spells
        assertEquals(
            listOf(
                "HEALING_WORD", "FIRE_BOLT", "ELDRITCH_BLAST", "POISON_SPRAY", "SACRED_FLAME",
                "MAGIC_MISSILE", "HELLISH_REBUKE", "RAY_OF_FROST", "SHOCKING_GRASP", "CURE",
            ),
            spells.map { it.orderKey },
        )
        assertEquals(listOf(2, 1, 1, 1, 1, 3, 2, 1, 1, 2), spells.map { it.dice })
        assertEquals(listOf(4, 10, 10, 12, 8, 4, 10, 8, 8, 8), spells.map { it.sides })
        assertEquals(
            listOf("HEAL", "ATTACK", "ATTACK", "ATTACK", "SAVE_NONE", "VOLLEY", "RETALIATE", "ATTACK", "ATTACK", "HEAL"),
            spells.map {
                it.family
            },
        )
        assertEquals(SpellRange.Touch, spells.last().range)
        assertEquals(SpellCastTiming.Action, spells.last().timing)
        assertNull(spells.last().damage)
        assertEquals(setOf(SpellComponent.V, SpellComponent.S), spells.last().components)
        assertEquals(DamageType.LIGHTNING, spells[8].damage)
        assertEquals("MELEE", spells[8].mode)
        assertEquals("NO_OPPORTUNITY", spells[8].rider)
        assertEquals("SLOW_10", spells[7].rider)
        assertEquals("BEAMS", spells[2].upgrade)
        assertEquals("DEX", spells[4].save)
        assertEquals("DEX", spells[6].save)
        assertEquals(1, spells[5].bonus)
    }

    @Test
    fun packagedHeadersMatchIndependentFrozenCatalog() {
        val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        assertEquals(pin.required("source").required("sha256").textValue(), fileHash(path).raw)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}?mode=ro&immutable=1").use { connection ->
            PrototypeLibrary.spells.forEach { checkHeader(connection, it) }
        }
    }

    @Test
    fun snapshotIsReadOnlyAndPublicCollectionsCannotBeChanged() {
        PrototypeSnapshot.open(bytes, pin).use { connection ->
            assertThrows(SQLException::class.java) {
                connection.createStatement().use { it.executeUpdate("UPDATE spell SET version=2") }
            }
        }
        assertThrows(UnsupportedOperationException::class.java) { (PrototypeLibrary.spells as MutableList).clear() }
        assertThrows(UnsupportedOperationException::class.java) { (PrototypeLibrary.spells.first().classes as MutableSet).clear() }
        assertEquals(10, PrototypeLibrary.spells.size)
    }

    @Test
    fun byteTamperingAndWrongSchemaAreRejectedBeforeExposure() {
        val changed = bytes.copyOf().also { it[it.lastIndex] = (it.last() + 1).toByte() }
        assertThrows(IllegalArgumentException::class.java) { PrototypeSnapshot.read(changed, pin) }
        val (wrongVersion, wrongPin) = fixture.modified("PRAGMA user_version=2")
        assertThrows(IllegalArgumentException::class.java) { PrototypeSnapshot.read(wrongVersion, wrongPin) }
    }

    @Test
    fun brokenReferencesAndIncompleteEffectsAreRejected() {
        val (broken, brokenPin) = fixture.modified("PRAGMA foreign_keys=OFF", "UPDATE spell SET effect_id=9000 WHERE ordinal=0")
        assertThrows(IllegalArgumentException::class.java) { PrototypeSnapshot.read(broken, brokenPin) }
        val (incomplete, incompletePin) = fixture.modified(
            "UPDATE effect SET mode_id=NULL WHERE id=(SELECT effect_id FROM spell WHERE ordinal=1)",
        )
        assertThrows(IllegalArgumentException::class.java) { PrototypeSnapshot.read(incomplete, incompletePin) }
    }

    private fun checkHeader(connection: Connection, spell: SpellPrototypeRow) {
        connection.prepareStatement("SELECT * FROM mech_spells WHERE entity_id=?").use { statement ->
            statement.setString(1, spell.id)
            statement.executeQuery().use { row -> compareHeader(row, spell) }
        }
    }

    private fun compareHeader(row: ResultSet, spell: SpellPrototypeRow) {
        check(row.next())
        assertEquals(row.getInt("level"), spell.circle)
        assertEquals(row.getString("school").uppercase(), spell.school.name)
        assertEquals(
            CatalogJsonFacts.node(row.getString("classes_json")).map { it.textValue().uppercase() }.toSet(),
            spell.classes.map { it.name }.toSet(),
        )
        assertEquals(
            CatalogJsonFacts.node(row.getString("components_json")).map { it.textValue() }.toSet(),
            spell.components.map { it.name }.toSet(),
        )
        assertFalse(row.next())
    }
}
