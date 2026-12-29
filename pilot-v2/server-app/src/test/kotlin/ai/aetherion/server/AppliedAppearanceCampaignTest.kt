package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path

internal class AppliedAppearanceCampaignTest {
    @TempDir
    lateinit var directory: Path

    @Test
    fun successfulAndFailedChecksKeepTheirAppliedIdentityAcrossReplayButNotTheNextOperation() {
        for ((face, success) in listOf(20 to true, 1 to false)) {
            val results = dictionaries().mapIndexed { index, terms ->
                val game = fixture("check-$face-$index")
                game.check(terms, face, success)
            }
            assertEquals(results.first(), results.last())
        }
    }

    @Test
    fun executedPartySpellKeepsItsIdentityAcrossReplayAndHasTheSameMechanicsInBothWorlds() {
        val results = dictionaries().mapIndexed { index, terms ->
            fixture("spell-$index").spell(terms)
        }
        assertEquals(results.first(), results.last())
    }

    private fun fixture(name: String) = AppliedAppearanceFixture().also {
        it.directory = Files.createDirectories(directory.resolve(name))
    }

    private fun dictionaries() = listOf(
        WorldTerms(
            "RU",
            mapOf("classWIZARD" to "Волхв", "ARCANA" to "Знание узоров", "spell:fire-bolt" to "Искра рассвета"),
            appearances = mapOf(
                "ARCANA" to "Скрытый узор проступает в памяти героя.",
                "spell:fire-bolt" to "Алая искра срывается с раскрытой ладони.",
            ),
        ),
        WorldTerms(
            "RU",
            mapOf("classWIZARD" to "Певец", "ARCANA" to "Память ветра", "spell:fire-bolt" to "Пылающий лист"),
            appearances = mapOf(
                "ARCANA" to "Герой вслушивается в тихое эхо древних знаний.",
                "spell:fire-bolt" to "Пылающий лист летит вслед за движением пальцев.",
            ),
        ),
    )
}

private class AppliedAppearanceFixture : CampaignRuntimeFixture() {
    private var checking = false

    override val gm = StoryPort { role, context ->
        when {
            role == StoryRole.ARCHITECT -> {
                val world = trialJson.readTree(super.gm.propose(role, context)) as ObjectNode
                world.put("secondPerson", "Лев").put("secondNeed", "Вернуть часы")
                    .put("thirdPerson", "Мира").put("thirdNeed", "Найти ключ").toString()
            }
            role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer(if (checking) "NONE" else "DUEL_OPENING", ""))
            checking && role == StoryRole.GM -> trialJson.writeValueAsString(SceneOffer("RULE", "Исход проверки ещё неизвестен.", ""))
            checking && role == StoryRole.CHECK -> trialJson.writeValueAsString(
                mapOf(
                    "skill" to "ARCANA",
                    "ability" to "INT",
                    "dc" to "10",
                    "onSuccess" to "Знаки понятны.",
                    "onFailure" to "Знаки остались непонятны.",
                ),
            )
            else -> super.gm.propose(role, context)
        }
    }

    private fun begin(terms: WorldTerms) {
        send(
            CampaignVerb.CREATE,
            group.copy(
                heroes = group.heroes.map { it.copy(basis = if (it.seat == "p1") ClassBasis.WIZARD else ClassBasis.FIGHTER) },
                worldTerms = terms,
            ),
        )
        send(CampaignVerb.ACCEPT)
        val input = trialJson.valueToTree<ObjectNode>(characterInput(ClassBasis.WIZARD).copy(armor = null, shield = false))
        input.putArray("spells").add("spell:fire-bolt")
        send(CampaignVerb.SHEET, input)
    }

    fun check(terms: WorldTerms, face: Int, success: Boolean): CampaignRoll {
        begin(terms)
        checking = true
        val proposed = say("Изучаю знаки на накладной.")
        assertNotNull(proposed["plan"])
        assertFalse(proposed.containsKey("actionTerm"))
        faces.add(face)
        val operation = cmd(CampaignVerb.ROLL)
        val rolled = send(CampaignVerb.ROLL)
        assertEquals("ARCANA", rolled["actionTerm"])
        assertEquals(rolled, run(operation))
        assertEquals(rolled, run())
        val result = requireNotNull(saved().base.lastRoll)
        assertEquals(success, result.success)
        assertTrue(faces.isEmpty())

        val next = say("Изучаю другой знак на накладной.")
        assertFalse(next.containsKey("actionTerm"))
        assertFalse(send(CampaignVerb.CANCEL).containsKey("actionTerm"))
        assertFalse(run().containsKey("actionTerm"))

        say("Изучаю последний знак на накладной.")
        faces.add(face)
        assertEquals("ARCANA", send(CampaignVerb.ROLL)["actionTerm"])
        val curtain = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("phase", "revision", "seat"), curtain.keys)
        assertFalse(run().containsKey("actionTerm"))
        who = "p2"
        assertFalse(send(CampaignVerb.REVEAL).containsKey("actionTerm"))
        return result
    }

    fun spell(terms: WorldTerms): Pair<Any?, ActorRuntimeState> {
        begin(terms)
        val proposed = say("Вызываю Дину на поединок")
        assertFalse(proposed.containsKey("actionTerm"))
        faces.addAll(listOf(19, 1))
        val started = send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        assertFalse(started.containsKey("actionTerm"))
        assertNotNull(saved().party)
        val key = "FIRE_BOLT:resident:opening"
        assertTrue(key in ((started["battle"] as Map<*, *>)["legal"] as List<*>))
        faces.addAll(listOf(20, 19, 2))
        val operation = cmd(CampaignVerb.BATTLE, mapOf("order" to key))
        val cast = send(CampaignVerb.BATTLE, mapOf("order" to key))
        assertEquals("spell:fire-bolt", cast["actionTerm"])
        assertEquals(2, (cast["battle"] as Map<*, *>)["damage"])
        assertEquals(cast, run(operation))
        assertEquals(cast, run())
        val actor = saved().actor()
        assertTrue(faces.isEmpty())
        val next = send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        assertFalse(next.containsKey("actionTerm"))
        assertFalse(run().containsKey("actionTerm"))
        return cast["battle"] to actor
    }

    private fun saved(): CampaignSessionV2 {
        var state: CampaignSessionV2? = null
        useStore { state = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(state)
    }
}
