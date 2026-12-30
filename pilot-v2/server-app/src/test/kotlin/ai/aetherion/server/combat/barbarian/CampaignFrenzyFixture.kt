package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import java.nio.file.Path

/** Earns Berserker through the dispatcher; inherited commands reopen SQLite and verify chronicle readback. */
internal abstract class CampaignFrenzyFixture : CampaignRecklessFixture() {
    private var milestone = 1
    override val gm = StoryPort { role, context ->
        if (milestone > 1 && growthScene && role == StoryRole.GM) {
            val consequence = when (milestone) {
                2 -> "Пленные освобождены и вернулись домой."
                3 -> "Часы возвращены владельцам, мастерская снова работает."
                else -> "Завал разобран, дорога на перевал открыта."
            }
            trialJson.writeValueAsString(SceneOffer("SCENE", "Караван добрался до башни.", consequence))
        } else {
            super.gm.propose(role, context)
        }
    }

    /** Keeps class access sheet-derived rather than assigning the new combat flag in a fixture. */
    protected fun prepareFrenzy(
        party: Boolean = false,
        third: Boolean = true,
        weapon: String? = null,
        ability: String = "STR",
        strength: Int = 12,
    ) {
        prepareFrenzySheets(party, weapon, ability, strength)
        say("Подниму флаг и открою проход беженцам.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        if (third) {
            milestone = 2
            growthScene = true
            say("Договариваюсь об освобождении пленных.")
            send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
            send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED", "subclass" to "BERSERKER"))
            assertEquals(HeroSubclass.BERSERKER, saved().growth?.gains?.get("p1")?.third?.subclass)
            assertEquals(3, saved().actors.getValue("p1").availableHitDice.size)
        }
        growthScene = false
    }

    /** Low Strength is a valid manual sheet and lets the catalog commoner survive a minimum rider hit. */
    private fun prepareFrenzySheets(party: Boolean, weapon: String?, ability: String, strength: Int) {
        val heroes = draft(if (party) 2 else 1).heroes.map {
            it.copy(basis = if (it.seat == "p1") ClassBasis.BARBARIAN else ClassBasis.FIGHTER)
        }
        send(CampaignVerb.CREATE, Company("p1", "Застава у ледяного моста", heroes))
        send(CampaignVerb.ACCEPT)
        heroes.forEach { hero ->
            if (who != hero.seat) {
                send(CampaignVerb.PASS, mapOf("next" to hero.seat))
                reveal(hero.seat)
            }
            val input = characterInput(
                hero.basis,
            ).copy(armor = null, shield = false, strength = strength, dexterity = 14, constitution = 16)
            val node = trialJson.valueToTree<ObjectNode>(input)
            if (hero.seat == "p1" && weapon != null) node.put("weapon", weapon).put("weaponAbility", ability)
            send(CampaignVerb.SHEET, node)
        }
        if (who != "p1") {
            send(CampaignVerb.PASS, mapOf("next" to "p1"))
            reveal("p1")
        }
    }

    /** Two further independent outcomes grant Extra Attack without directly editing a saved level or combatant. */
    protected fun advanceFrenzyToFifth() {
        growthScene = true
        milestone = 3
        say("Возвращаю похищенные часы мастерам.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED", "abilities" to listOf("CON", "CON")))
        milestone = 4
        say("Снимаю завал на перевале.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(5, saved().actors.getValue("p1").availableHitDice.size)
        growthScene = false
    }

    /** Reuses the production adapter and closes it even when malformed replay is rejected. */
    protected fun <T> frenzyEngine(block: (CampaignBattle, CampaignSessionV2) -> T): T {
        val game = saved()
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            block(CampaignBattle(catalog, DicePort { faces.removeFirst() }), game)
        }
    }

    /** Old absent fields keep canonical delta hashes and exact history restoration, not just JSON readability. */
    protected fun assertOldFrenzySnapshot(game: CampaignSessionV2) {
        val json = CampaignDelta.encodeCurrent(game)
        assertFalse(json.contains("firstHitFrom"))
        assertEquals(game, CampaignDelta.decodeCurrent(json))
        val delta = CampaignDelta.encode(null, game)
        val history = trialJson.createObjectNode()
        CampaignDelta.apply(history, delta)
        val restored = CampaignDelta.decodeHistory(history)
        CampaignDelta.verifyHead(delta, restored)
        assertEquals(game, restored)
        assertEquals(json, CampaignDelta.encodeCurrent(restored))
    }

    protected fun frenzyKey(party: Boolean, key: String = "RECKLESS_STRIKE") = key + if (party) ":resident:opening" else ""

    protected fun frenzyJournal() = trialJson.readTree(CampaignDelta.encodeCurrent(saved())).let {
        if (it.path("party").isObject) it.path("party") else it.path("battle")
    }
}
