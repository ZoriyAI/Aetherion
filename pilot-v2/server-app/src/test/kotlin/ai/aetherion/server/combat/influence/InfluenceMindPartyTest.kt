package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Attitude
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Reception
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class InfluenceMindPartyTest : PartyTacticsFixture() {
    private val terms = InfluenceTerms(ResidentKey.OPENING, true, Reception.HESITANT, Attitude.HOSTILE, Skill.PERSUASION)

    /** Isolated engine fixture: an earned level is applied before the retained initial battle state. */
    private fun veteranParty(block: (CampaignBattle, CampaignSessionV2, PartyResult) -> Unit) {
        start()
        withParty { engine, original, current ->
            val sheet = original.sheet(engine.armorTable, "p1")
            val gain = LevelGain(null, LevelGain.fixedGain(sheet))
            val game = original.copy(growth = CampaignGrowth(gains = mapOf("p1" to gain)))
            val heroes = current.journal.challenge.heroes.map {
                if (it.initial.hero == "p1") it.copy(initial = gain.apply(sheet, it.initial)) else it
            }
            val log = current.journal.copy(challenge = current.journal.challenge.copy(heroes = heroes))
            val npc = engine.group.resume(game, log)
            val hero = engine.group.act(game, npc, "END_TURN")
            assertEquals("p1", hero.frame.next.raw)
            block(engine, game, hero)
        }
    }

    @Test
    fun successPreservesD20sAndOtherHeroesButStillRequiresGroupConsent() = veteranParty { engine, game, before ->
        faces.addAll(listOf(11, 19))
        val failed = engine.group.act(game, before, "INFLUENCE", terms)
        val test = requireNotNull(failed.frame.state.test)
        assertEquals(10, test.total)
        assertFalse(test.success)
        assertFalse("INFLUENCE_MIND" in failed.legal)
        val ally = failed.actors.getValue("p2")
        faces.add(5)
        val improved = engine.group.act(game, failed, "INFLUENCE_MIND", terms)
        assertEquals(test.copy(total = 15, success = true), improved.frame.state.test)
        assertEquals(listOf(ThrownFace(20, 11), ThrownFace(20, 19)), improved.journal.decisions[1].rolls)
        assertEquals(listOf(ThrownFace(10, 5)), improved.journal.decisions.last().rolls)
        assertEquals(ally, improved.actors.getValue("p2"))
        val actor = improved.actors.getValue("p1")
        assertEquals(0, actor.left(Pool.ACTION))
        assertEquals(1, actor.left(Pool.BONUS_ACTION))
        assertEquals(1, actor.left(Pool.REACTION))
        assertEquals(1, actor.left(Pool.SECOND_WIND))
        assertEquals(failed.actors.getValue("p1").currentHp, actor.currentHp)
        assertEquals(setOf(ActorId(terms.recipient.instance)), improved.frame.willing)
        assertNull(improved.outcome)
        assertFalse(improved.frame.truce)
        assertTrue(improved.frame.readyForPeace(setOf(ActorId("p1"), ActorId("p2"))))
        val log = trialJson.readValue(trialJson.writeValueAsBytes(improved.journal), PartyJournal::class.java)
        assertEquals(improved, engine.group.resume(game, log))
        assertEquals(EncounterResult.TRUCE, engine.group.act(game, improved, "RATIFY").outcome)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun failedEnhancementHasNoSpendAndCannotRepeatDelayOrEnterWithoutTerms() = veteranParty { engine, game, before ->
        faces.addAll(listOf(11, 19))
        val selected = terms.copy(ceasefire = false)
        val failed = engine.group.act(game, before, "INFLUENCE", selected)
        faces.add(4)
        val improved = engine.group.act(game, failed, "INFLUENCE_MIND", selected)
        assertEquals(14, improved.frame.state.test?.total)
        assertFalse(requireNotNull(improved.frame.state.test).success)
        assertEquals(failed.actors, improved.actors)
        assertEquals(emptySet<ActorId>(), improved.frame.willing)
        assertEquals(improved, engine.group.resume(game, improved.journal))
        assertThrows(IllegalArgumentException::class.java) { engine.group.act(game, improved, "INFLUENCE_MIND", selected) }
        assertThrows(IllegalArgumentException::class.java) { engine.group.act(game, failed, "INFLUENCE_MIND") }
        val delayed = engine.group.act(game, failed, "END_TURN")
        assertThrows(IllegalArgumentException::class.java) { engine.group.act(game, delayed, "INFLUENCE_MIND", selected) }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun changedTermsOwnerTestAndReplayOrderCannotSubstituteTheCommittedInfluence() = veteranParty { engine, game, before ->
        faces.addAll(listOf(11, 19))
        val failed = engine.group.act(game, before, "INFLUENCE", terms)
        val alternatives = listOf(
            terms.copy(ceasefire = false),
            terms.copy(recipient = ResidentKey.SECOND),
            terms.copy(reception = Reception.WILLING),
            terms.copy(attitude = Attitude.FRIENDLY),
            terms.copy(skill = Skill.DECEPTION),
        )
        val step = PartyDecision("p1", "INFLUENCE_MIND", listOf(ThrownFace(10, 5)), terms)
        alternatives.forEach { selected ->
            assertThrows(IllegalArgumentException::class.java) { engine.group.act(game, failed, "INFLUENCE_MIND", selected) }
            val log = failed.journal.copy(decisions = failed.journal.decisions + step.copy(influence = selected))
            assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, log) }
        }
        val test = requireNotNull(failed.frame.state.test)
        val forgedFrame = failed.frame.copy(state = failed.frame.state.copy(test = test.copy(total = 14)))
        assertThrows(IllegalArgumentException::class.java) {
            engine.group.act(game, failed.copy(frame = forgedFrame), "INFLUENCE_MIND", terms)
        }
        val enhanced = failed.journal.copy(decisions = failed.journal.decisions + step)
        val corruptions = listOf(
            enhanced.copy(decisions = enhanced.decisions + step),
            enhanced.copy(decisions = listOf(step)),
            failed.journal.copy(decisions = failed.journal.decisions + step.copy(owner = "p2")),
            failed.journal.copy(decisions = failed.journal.decisions + step.copy(rolls = emptyList())),
            failed.journal.copy(decisions = failed.journal.decisions + step.copy(rolls = listOf(ThrownFace(20, 5)))),
            failed.journal.copy(decisions = failed.journal.decisions + step.copy(rolls = listOf(ThrownFace(10, 5), ThrownFace(10, 5)))),
        )
        corruptions.forEach { assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, it) } }
        assertTrue(faces.isEmpty())
    }

    private fun ActorRuntimeState.left(pool: Pool) = resources.single { it.pool == pool }.left
}
