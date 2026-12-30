package ai.aetherion.catalog

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager
import java.sql.SQLException

class CampaignGearHistoryTest {
    @Test
    fun `SHEET and GEAR preserve identity origin and exact ownership through restart`() {
        val path = Files.createTempDirectory("aetherion-gear-history-").resolve("save.sqlite")
        val save = sampleSave().copy(stateVersion = 1)
        val first = gearWeapon()
        val images = listOf(
            first,
            first.copy(state = gearImage("hero:p1", false)),
            first.copy(state = gearImage("hero:p2", false)),
            first.copy(state = gearImage("hero:p2", true)),
        )
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            storage.transaction {
                it.save(save)
                it.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = gearHeroes()))
            }
            appendGearImages(storage, images)
            assertThrows(StorageFailure.Conflict::class.java) {
                storage.appendEvent(save.campaignId, historyEvent(5, "GEAR", objects = listOf(images.last())))
            }
        }
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            assertEquals(images, storage.history(save.campaignId, 1, 5).flatMap { it.objects })
        }
        assertGearTimeline(path)
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_objects WHERE object_key='weapon:p1:1'"))
        assertEquals("hero:p1", queryTestText(path, "SELECT DISTINCT parent_key FROM campaign_weapon_ownership_trail"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }

    @Test
    fun `invalid owner or held rolls back snapshot event and projection`() {
        val path = Files.createTempDirectory("aetherion-gear-invalid-").resolve("save.sqlite")
        val save = sampleSave().copy(stateVersion = 1)
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            storage.transaction {
                it.save(save)
                it.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = gearHeroes() + gearWeapon()))
            }
            listOf(
                "{\"owner\":\"hero:absent\",\"held\":true}",
                "{\"owner\":null}",
                "{\"owner\":\"hero:p1\",\"held\":\"false\"}",
                "{\"owner\":\"hero:p1\",\"held\":null}",
            ).forEach { image ->
                assertThrows(StorageFailure.Unavailable::class.java) {
                    storage.transaction {
                        it.save(save.copy(stateVersion = 2), 1)
                        it.appendEvent(save.campaignId, historyEvent(2, "GEAR", objects = listOf(gearWeapon().copy(state = image))))
                    }
                }
                assertEquals(save, storage.load(save.campaignId))
                assertEquals(1, storage.history(save.campaignId, -1, 2).size)
            }
        }
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_weapon_states"))
    }

    @Test
    fun `projection foreign keys and image guard reject a hero from another game`() {
        val path = Files.createTempDirectory("aetherion-gear-cross-game-").resolve("save.sqlite")
        val left = sampleSave("left").copy(stateVersion = 1)
        val right = left.copy(campaignId = CampaignId("right"))
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            storage.transaction { tx ->
                listOf(left, right).forEach {
                    tx.save(it)
                    tx.appendEvent(it.campaignId, historyEvent(1, "CREATE", objects = gearHeroes() + gearWeapon()))
                }
            }
        }
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.configureSafety()
            val failure = assertThrows(SQLException::class.java) {
                connection.createStatement().use {
                    it.executeUpdate(
                        "INSERT INTO campaign_weapon_states(version_pk,owner_object_pk,held) " +
                            "SELECT w.version_pk,h.object_pk,1 FROM campaign_weapon_ownership_trail w " +
                            "CROSS JOIN campaign_object_trail h WHERE w.campaign_id='left' " +
                            "AND h.campaign_id='right' AND h.object_key='hero:p1'",
                    )
                }
            }
            assertTrue(failure.message.orEmpty().contains("same game"))
            assertEquals("2", queryTestText(connection, "SELECT count(*) FROM pragma_foreign_key_list('campaign_weapon_states')"))
            assertThrows(SQLException::class.java) {
                connection.createStatement().use { it.executeUpdate("UPDATE campaign_weapon_states SET held=0") }
            }
        }
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_weapon_states"))
    }
}

internal fun gearHeroes() = listOf(
    ObjectVersion("hero:p1", "HERO", "class:fighter", null, "{}"),
    ObjectVersion("hero:p2", "HERO", "class:rogue", null, "{}"),
)

internal fun gearWeapon() = ObjectVersion(
    "weapon:p1:1",
    "WEAPON",
    "weapon:dagger",
    "hero:p1",
    "{\"owner\":\"hero:p1\",\"ability\":\"STR\"}",
)

internal fun gearImage(owner: String, held: Boolean) = "{\"owner\":\"$owner\",\"ability\":\"DEX\",\"held\":$held}"

private fun appendGearImages(storage: ai.aetherion.domain.CampaignStoragePort, images: List<ObjectVersion>) {
    val save = sampleSave().copy(stateVersion = 1)
    images.forEachIndexed { index, image ->
        val revision = index + 2L
        storage.transaction {
            it.save(save.copy(stateVersion = revision), revision - 1)
            it.appendEvent(save.campaignId, historyEvent(revision, if (index == 0) "SHEET" else "GEAR", objects = listOf(image)))
        }
    }
}

private fun assertGearTimeline(path: Path) {
    assertEquals(
        "2:hero:p1:1:3,3:hero:p1:0:4,4:hero:p2:0:5,5:hero:p2:1:open",
        queryTestText(
            path,
            "SELECT group_concat(image) FROM (SELECT revision || ':' || owner_key || ':' || held || ':' || " +
                "coalesce(until_revision,'open') AS image FROM campaign_weapon_ownership_trail ORDER BY revision)",
        ),
    )
}
