package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignId
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class GmReferencesCampaignTest : CombatFixture() {
    @Test
    fun deliveredGmQuestionKeepsWordsAndHistoryAndCannotMutateHeroOrSharedJournal() {
        val battle = CampaignBattle(catalog, DicePort { error("A question must not roll") })
        val state = preparedReferenceSession(battle)
        var delivered = ""
        val director = StoryPort { role, context ->
            assertEquals(StoryRole.GM, role)
            delivered = context
            trialJson.writeValueAsString(SceneOffer("ANSWER", "Кинжал — оружие для ближнего боя и метания.", ""))
        }
        val speech = CampaignSpeech(director, null, battle, DraftAudit.NONE, GmReferences(catalog) { true })
        val words = "Что можно делать кинжалом?"
        val line = HeroLine("p1", MoveKind.QUESTION, null, words)
        val command = CampaignCommand(
            "0".repeat(32),
            0,
            "p1",
            CampaignVerb.SPEAK,
            trialJson.valueToTree(mapOf("confirmed" to false, "line" to line)),
        )
        val after = speech.propose(CampaignId("gm-reference-test"), state, command)
        val context = trialJson.readTree(delivered)
        assertEquals(words, context.required("current").required("words").asText())
        assertTrue(context.has("gmReferences"))
        assertFalse(delivered.contains("item:"))
        assertFalse(delivered.contains("currentHp"))
        val expected = SeatReply("Кинжал — оружие для ближнего боя и метания.", state.base.revision + 1)
        assertEquals(state.copy(seatReplies = mapOf("p1" to expected)), after.copy(base = after.base.copy(answer = state.base.answer)))
        assertEquals(state.base.story.history, after.base.story.history)
        assertEquals(NarrationKind.ANSWER, after.base.answer?.kind)
    }

    @Test
    fun personalPromiseLookupCannotInventAnAgreementOrSendAnUnnecessaryToolRequest() {
        val battle = CampaignBattle(catalog, DicePort { error("lookup rolled") })
        val state = preparedReferenceSession(battle)
        val speech = CampaignSpeech(StoryPort { _, _ -> error("unexpected model") }, null, battle, DraftAudit.NONE)
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Кому я обещал помочь?")
        val cmd = CampaignCommand(
            "0".repeat(32),
            0,
            "p1",
            CampaignVerb.SPEAK,
            trialJson.valueToTree(mapOf("confirmed" to false, "line" to line)),
        )
        val result = speech.propose(CampaignId("gm-reference-test"), state, cmd)
        assertTrue("не нашёл" in requireNotNull(result.base.answer).reply)
        assertEquals(state, result.copy(base = result.base.copy(answer = state.base.answer)))
        assertEquals(null, PersonalPromiseQuestion.answer(state, line.copy(kind = MoveKind.FREE)))
        assertEquals(null, PersonalPromiseQuestion.answer(state, line.copy(words = "Кому я обещал помочь, если соглашусь?")))
    }

    @Test
    fun personalQuotesRetainNegationAndExcludeOtherSeatsAndNarration() {
        val battle = CampaignBattle(catalog, DicePort { error("no dice") })
        val state = preparedReferenceSession(battle)
        val story = state.base.story
        val group = story.group.copy(heroes = story.group.heroes + TrialHero("p2", "Мира", ClassBasis.BARD, null))
        val scene = Narration(NarrationKind.SCENE, "Другой житель обещал помочь Арне.", "В порту тихо.")
        val exchanges = listOf(
            Exchange(HeroLine("p1", MoveKind.FREE, null, "Я не обещал помогать кузнецу."), scene),
            Exchange(HeroLine("p2", MoveKind.FREE, null, "Я обещаю помочь садовнику."), scene),
        )
        val saved = state.copy(base = state.base.copy(story = story.copy(group = group, history = exchanges)))
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Что я обещал?")
        val reply = requireNotNull(PersonalPromiseQuestion.answer(saved, line)).reply
        assertTrue("Я не обещал помогать кузнецу." in reply)
        assertFalse("садовнику" in reply || "Арне" in reply)
    }
}

internal fun preparedReferenceSession(battle: CampaignBattle): CampaignSessionV2 {
    val group = Company("p1", "Мир стеклянных кораблей", listOf(TrialHero("p1", "Моряк", ClassBasis.FIGHTER, "Навигатор")))
    val world = Setting("Причал", "Мастер", "Починить парус", "Ясное утро", "Парус", "Остров")
    val base = CampaignSessionV1.initial(group, world).copy(
        phase = CampaignPhase.PLAY,
        sheets = mapOf("p1" to characterInput(ClassBasis.FIGHTER)),
    )
    return CampaignSessionV2.upgrade(base, battle.armorTable).copy(
        equipped = mapOf("p1" to HeldWeapon("p1", "item:" + "1".repeat(32), "weapon:dagger", "DEX")),
    )
}
