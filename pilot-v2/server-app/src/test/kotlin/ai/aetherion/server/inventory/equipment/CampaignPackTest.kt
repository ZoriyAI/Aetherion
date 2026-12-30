package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.sql.DriverManager

internal open class CampaignPackFixture : CampaignPartyFixture() {
    protected fun armed(second: Boolean = true) {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, weaponSheet("weapon:dagger", "DEX"))
        if (second) {
            send(CampaignVerb.PASS, mapOf("next" to "p2"))
            reveal("p2")
            send(CampaignVerb.SHEET, weaponSheet("weapon:longsword", "STR"))
            send(CampaignVerb.PASS, mapOf("next" to "p1"))
            reveal("p1")
        }
    }

    protected fun weaponSheet(id: String, ability: String): ObjectNode =
        trialJson.valueToTree<ObjectNode>(sheet).put("weapon", id).put("weaponAbility", ability)

    protected fun gear(action: String, instance: String, vararg extra: Pair<String, String>) =
        send(CampaignVerb.GEAR, gearInput(action, instance, *extra))

    protected fun gearInput(action: String, instance: String, vararg extra: Pair<String, String>) =
        mapOf("action" to action, "instanceId" to instance) + extra

    protected fun pack(view: Map<String, Any?> = run()) = requireNotNull(view["pack"] as Map<*, *>?)

    protected fun items(view: Map<String, Any?> = run()) = pack(view)["items"] as List<*>

    protected fun rejects(input: Any) {
        val before = saved()
        val view = run()
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.GEAR, input)) }
        assertEquals(before, saved())
        assertEquals(view, run())
    }
}

internal class CampaignPackTest : CampaignPackFixture() {
    @Test
    fun offerKeepsOwnershipUntilSeparateConsentAndDeclineIsReplaySafe() {
        armed()
        val before = saved()
        val weapon = before.equipped.getValue("p1")
        val offering = cmd(CampaignVerb.GEAR, gearInput("OFFER", weapon.instanceId, "to" to "p2"))
        val curtain = gear("OFFER", weapon.instanceId, "to" to "p2")
        assertEquals(setOf("phase", "revision", "seat"), curtain.keys)
        assertEquals(curtain, run(offering))
        assertEquals(before.equipped, saved().equipped)
        val received = reveal("p2")
        assertEquals("p1", (pack(received)["offer"] as Map<*, *>)["from"])
        assertFalse(items(received).any { (it as Map<*, *>)["instanceId"] == weapon.instanceId })
        assertEquals(before.equipped, saved().equipped)
        rejects(gearInput("ACCEPT", before.equipped.getValue("p2").instanceId))
        rejects(gearInput("STOW", before.equipped.getValue("p2").instanceId))
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.PASS, mapOf("next" to "p1"))) }
        val waiting = saved().pack
        send(CampaignVerb.CONTINUE)
        assertEquals(waiting, saved().pack)
        assertThrows(IllegalArgumentException::class.java) {
            run(cmd(CampaignVerb.GEAR, gearInput("ACCEPT", weapon.instanceId)).copy(seat = "p1"))
        }
        val decline = cmd(CampaignVerb.GEAR, gearInput("DECLINE", weapon.instanceId))
        val declined = gear("DECLINE", weapon.instanceId)
        assertEquals(declined, run(decline))
        assertEquals(before.equipped, saved().equipped)
        assertNull(saved().pack?.offer)
        assertTrue(saved().pack?.origins.orEmpty().isEmpty())
        assertNull(pack(reveal("p1"))["offer"])
        assertTrue(faces.isEmpty())
    }

    @Test
    fun acceptedWeaponIsStowedThenSwapsGripWithoutMovingMasteryOrOrigin() {
        armed()
        val before = saved()
        val dagger = before.equipped.getValue("p1")
        val sword = before.equipped.getValue("p2")
        gear("OFFER", dagger.instanceId, "to" to "p2")
        reveal("p2")
        val consent = cmd(CampaignVerb.GEAR, gearInput("ACCEPT", dagger.instanceId))
        val accepted = gear("ACCEPT", dagger.instanceId)
        assertEquals(accepted, run(consent))
        assertEquals(before.base.sheets, saved().base.sheets)
        assertEquals(before.training, saved().training)
        assertNull(saved().equipped["p1"])
        assertEquals(sword, saved().equipped["p2"])
        assertEquals(dagger.copy(owner = "p2"), saved().pack?.stowed?.single())
        assertEquals("p1", saved().pack?.origins?.get(dagger.instanceId))
        assertTrue(items(reveal("p1")).isEmpty())
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        val held = gear("EQUIP", dagger.instanceId, "ability" to "STR")
        assertEquals("STR", saved().equipped.getValue("p2").ability)
        assertEquals(listOf(sword), saved().pack?.stowed)
        assertEquals(1, items(held).count { (it as Map<*, *>)["held"] == true })
        rejects(gearInput("EQUIP", sword.instanceId, "ability" to "DEX"))
        assertTrue(faces.isEmpty())
    }
}

internal class CampaignPackOriginTest : CampaignPackFixture() {
    @Test
    fun stowedWeaponCanReturnWithoutChangingItsFirstOwnerOrJournalParent() {
        armed()
        val dagger = saved().equipped.getValue("p1")
        val stow = cmd(CampaignVerb.GEAR, gearInput("STOW", dagger.instanceId))
        val stored = gear("STOW", dagger.instanceId)
        assertEquals(stored, run(stow))
        rejects(gearInput("STOW", dagger.instanceId))
        gear("OFFER", dagger.instanceId, "to" to "p2")
        reveal("p2")
        gear("ACCEPT", dagger.instanceId)
        reveal("p1")
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        gear("OFFER", dagger.instanceId, "to" to "p1")
        reveal("p1")
        gear("ACCEPT", dagger.instanceId)
        assertEquals("p1", saved().pack?.stowed?.single()?.owner)
        assertEquals("p1", saved().pack?.origins?.get(dagger.instanceId))
        useStore { store ->
            val images = store.history(base, 0L, revision).flatMap { it.objects }.filter { it.key == dagger.instanceId }
            val initial = trialJson.readTree(requireNotNull(images.first().state))
            assertEquals(setOf("owner", "ability"), initial.fieldNames().asSequence().toSet())
            assertEquals("hero:p1", initial["owner"].textValue())
            assertTrue(images.all { it.parent == "hero:p1" && it.basis == dagger.id && it.state != null })
            assertTrue(images.any { trialJson.readTree(requireNotNull(it.state))["owner"].textValue() == "hero:p2" })
        }
        checkLinks()
        assertTrue(faces.isEmpty())
    }

    private fun checkStatement(statement: java.sql.Statement) {
        statement.executeQuery("PRAGMA foreign_key_check").use { assertFalse(it.next()) }
    }

    private fun checkLinks() {
        DriverManager.getConnection("jdbc:sqlite:${directory.resolve("trial.sqlite").toUri()}").use { connection ->
            connection.createStatement().use(::checkStatement)
        }
    }
}

internal class CampaignPackCommandTest : CampaignPackFixture() {
    @Test
    fun invalidFieldsInstancesRecipientsAndAbilitiesNeverAdvanceTheSave() {
        armed()
        val dagger = saved().equipped.getValue("p1")
        val sword = saved().equipped.getValue("p2")
        listOf(
            gearInput("STOW", sword.instanceId),
            gearInput("STOW", "item:" + "f".repeat(32)),
            gearInput("STOW", dagger.instanceId, "owner" to "p2"),
            gearInput("OFFER", dagger.instanceId, "to" to "p1"),
            gearInput("OFFER", dagger.instanceId, "to" to "p3"),
            gearInput("ACCEPT", dagger.instanceId),
            gearInput("DECLINE", dagger.instanceId),
            mapOf("action" to "STOW"),
            mapOf("action" to "STOW", "instanceId" to null),
            mapOf("action" to 1, "instanceId" to dagger.instanceId),
        ).forEach(::rejects)
        gear("STOW", dagger.instanceId)
        rejects(gearInput("EQUIP", dagger.instanceId, "ability" to "INT"))
        val equip = cmd(CampaignVerb.GEAR, gearInput("EQUIP", dagger.instanceId, "ability" to "DEX"))
        val equipped = gear("EQUIP", dagger.instanceId, "ability" to "DEX")
        assertEquals(equipped, run(equip))
        assertThrows(StorageFailure.Conflict::class.java) {
            run(equip.copy(input = trialJson.valueToTree(gearInput("STOW", dagger.instanceId))))
        }
        assertTrue(faces.isEmpty())
    }
}
