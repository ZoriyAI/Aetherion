package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.Pool
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignFourthGrowthTest : CampaignFourthGrowthFixture() {
    @Test
    fun aNewMilestoneOffersIndependentAsiChoicesWithoutReusingEarlierEvidenceOrLeakingAcrossHandoff() {
        val third = prepareIndependentMilestone()
        chooseFighterAndRevealBarbarian(third)
        val con = option(listOf("CON", "CON"))
        assertEquals(listOf(14, 14), con.required("scoresBefore").map(JsonNode::intValue))
        assertEquals(listOf(16, 16), con.required("scoresAfter").map(JsonNode::intValue))
        assertEquals(third.actors.getValue("p2").armorClass + 1, con.required("armorClass").intValue())
        val before = saved()
        val command = cmd(CampaignVerb.GROWTH, mapOf("decision" to "ROLL", "abilities" to listOf("CON", "CON")))
        faces.add(7)
        val rolled = grow("ROLL", listOf("CON", "CON"))
        assertEquals(rolled, run(command))
        assertEquals(rolled, run())
        val after = saved()
        assertEquals(7, receipt(after).required("fourth").required("face").intValue())
        assertEquals(13, receipt(after).required("fourth").required("gain").intValue())
        assertEquals(con.required("rollGains")[6].intValue(), after.actor().maxHp - before.actor().maxHp)
        assertEquals(con.required("armorClass").intValue(), after.actor().armorClass)
        assertEquals(16, trialJson.valueToTree<JsonNode>(rolled).required("sheet").required("constitution").intValue())
        assertEquals(before.actors.getValue("p1"), after.actors.getValue("p1"))
        assertEquals(4, after.actor().availableHitDice.size)
        assertEquals(receipt(third, "p2").required("third"), receipt(after).required("third"))
        assertEquals(receipt(third, "p2").required("gain"), receipt(after).required("gain"))
        assertEquals(1, fourth(rolled).required("options").size())
        assertEquals(3, reviews.size)
        assertTrue(faces.isEmpty())
    }

    private fun prepareIndependentMilestone(): CampaignSessionV2 {
        thirdLevelParty()
        val third = saved()
        assertEquals("WAIT", fourth().required("mode").textValue())
        reject(mapOf("decision" to "REVIEW"))
        reject(mapOf("decision" to "ROLL", "abilities" to listOf("CON", "CON")))
        assertEquals("REVIEW", fourth(thirdMilestone()).required("mode").textValue())
        assertEquals("CHOOSE", fourth(grow("REVIEW")).required("mode").textValue())
        val ready = saved()
        val tree = trialJson.valueToTree<JsonNode>(ready).required("growth")
        assertTrue(
            tree.required("fourthWindow").required("evidence").intValue() > tree.required("thirdWindow").required("evidence").intValue(),
        )
        assertTrue(reviews.last().contains(consequence))
        assertFalse(reviews.last().contains("Порт снова открыт беженцам."))
        assertFalse(reviews.last().contains("Пленные освобождены и вернулись домой."))
        return third
    }

    private fun chooseFighterAndRevealBarbarian(third: CampaignSessionV2) {
        val chosen = listOf("STR", "DEX")
        val preview = option(chosen)
        assertEquals(listOf(19, 14), preview.required("scoresBefore").map(JsonNode::intValue))
        assertEquals(listOf(20, 15), preview.required("scoresAfter").map(JsonNode::intValue))
        assertFalse(fourth().required("options").any { it.required("abilities").map(JsonNode::textValue) == listOf("STR", "STR") })
        val fixed = grow("FIXED", chosen)
        assertEquals(fixed, run())
        assertEquals(4, (fixed["growth"] as Map<*, *>)["level"])
        val shown = trialJson.valueToTree<JsonNode>(fixed).required("sheet")
        assertEquals(20, shown.required("strength").intValue())
        assertEquals(15, shown.required("dexterity").intValue())
        assertEquals(preview.required("fixedGain").intValue(), receipt().required("fourth").required("gain").intValue())
        assertTrue(receipt().required("fourth").required("face").isNull)
        assertEquals(third.actors.getValue("p2"), saved().actors.getValue("p2"))
        val hidden = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("phase", "revision", "seat"), hidden.keys)
        assertEquals(hidden, run())
        assertThrows(IllegalArgumentException::class.java) { grow("ROLL", listOf("CON", "CON")) }
        assertEquals("CHOOSE", fourth(reveal("p2")).required("mode").textValue())
    }
}

internal class CampaignFourthGrowthBoundaryTest : CampaignFourthGrowthFixture() {
    @Test
    fun malformedUnorderedAndOverCapAbilityChoicesRejectBeforeAnyRollOrWrite() {
        thirdLevelParty(1)
        thirdMilestone()
        grow("REVIEW")
        faces.add(8)
        val invalid = listOf<Any?>(
            null, "CON", emptyList<String>(), listOf("CON"), listOf("CON", "CON", "CON"),
            listOf("STR", "STR"), listOf("CON", "STR"), listOf("CON", "UNKNOWN"), listOf("CON", 1),
        )
        reject(mapOf("decision" to "ROLL"))
        invalid.forEach { reject(mapOf("decision" to "ROLL", "abilities" to it)) }
        reject(mapOf("decision" to "ROLL", "abilities" to listOf("CON", "CON"), "face" to 10))
        reject(mapOf("decision" to "FIXED", "abilities" to listOf("CON", "CON"), "subclass" to "CHAMPION"))
        val result = grow("ROLL", listOf("CON", "CON"))
        assertEquals("EARNED", fourth(result).required("mode").textValue())
        assertEquals(8, receipt().required("fourth").required("face").intValue())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun malformedAndZeroThirdReviewsCannotAwardFourthLevelOrReuseTheConsumedWindow() {
        thirdLevelParty(1)
        thirdMilestone()
        val before = saved()
        val view = run()
        for (bad in listOf(
            """{"event":2}""",
            """{"event":1.0}""",
            """{"event":true}""",
            """{"event":1,"abilities":["CON","CON"]}""",
            "{",
        )) {
            verdict = bad
            assertThrows(StorageFailure.Unavailable::class.java) { grow("REVIEW") }
            assertEquals(before, saved())
            assertEquals(view, run())
        }
        verdict = """{"event":0}"""
        assertEquals("WAIT", fourth(grow("REVIEW")).required("mode").textValue())
        assertEquals(before.actors, saved().actors)
        assertEquals(before.growth?.gains, saved().growth?.gains)
        assertNull(trialJson.valueToTree<JsonNode>(saved()).path("growth").get("fourthWindow"))
        reject(mapOf("decision" to "REVIEW"))
        reject(mapOf("decision" to "ROLL", "abilities" to listOf("CON", "CON")))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun oldAbsentFourthFieldsAndNewConstitutionReceiptsReopenWithoutRevalidatingOldHpAgainstNewScores() {
        thirdLevelParty(1)
        val old = saved()
        val legacy = trialJson.readTree(CampaignDelta.encodeCurrent(old)) as ObjectNode
        val growth = legacy.required("growth") as ObjectNode
        assertFalse(growth.has("fourthWindow"))
        assertFalse(growth.required("gains").required("p1").has("fourth"))
        assertEquals(old, CampaignDelta.decodeCurrent(legacy.toString()))
        thirdMilestone()
        grow("REVIEW")
        val input = mapOf("decision" to "FIXED", "abilities" to listOf("CON", "CON"))
        val command = cmd(CampaignVerb.GROWTH, input)
        val advanced = grow("FIXED", listOf("CON", "CON"))
        assertEquals(advanced, run(command))
        val next = saved()
        assertEquals(12, receipt(next).required("fourth").required("gain").intValue())
        assertEquals(old.actor().maxHp + 12, next.actor().maxHp)
        assertEquals(old.growth?.gains?.get("p1")?.gain, next.growth?.gains?.get("p1")?.gain)
        assertEquals(old.growth?.gains?.get("p1")?.third, next.growth?.gains?.get("p1")?.third)
        assertEquals(next, CampaignDelta.decodeCurrent(CampaignDelta.encodeCurrent(next)))
        assertEquals(advanced, run())
        consequence = "Паром восстановлен, жители снова пересекают реку."
        val later = say("Помогаю восстановить паром.")
        assertEquals("EARNED", fourth(later).required("mode").textValue())
        faces.add(5)
        assertEquals("REVIEW", trialJson.valueToTree<JsonNode>(later).required("growth").required("fifth").required("mode").textValue())
        grow("REVIEW")
        reject(mapOf("decision" to "REVIEW"))
        reject(mapOf("decision" to "FIXED", "abilities" to listOf("DEX", "DEX")))
        reject(mapOf("decision" to "ROLL", "abilities" to listOf("CON", "CON")))
        assertEquals(4, (run()["growth"] as Map<*, *>)["level"])
        assertEquals(4, reviews.size)
        assertEquals(listOf(5), faces.toList())
    }

    @Test
    fun fourthLevelKeepsWoundsSpentClassUsesAndTheCompletedBattleAtItsOriginalThirdLevel() {
        thirdLevelParty(1, strength = 10)
        faces.add(4)
        send(CampaignVerb.SECOND_WIND)
        publicScene = false
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 18, 1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT"))
        npc("ACCEPT")
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val ended = npc("TRUCE")
        val before = saved()
        assertEquals(1, before.actor().maxHp - before.actor().currentHp)
        val windBefore = before.actor().resources.single { it.pool == Pool.SECOND_WIND }
        assertEquals(1, windBefore.maximum - windBefore.left)
        grow("REVIEW")
        val advanced = grow("FIXED", listOf("CON", "CON"))
        assertEquals(advanced, run())
        val after = saved()
        assertEquals(before.battle, after.battle)
        assertEquals(ended["battle"], advanced["battle"])
        assertEquals(before.residents, after.residents)
        assertEquals(1, after.actor().maxHp - after.actor().currentHp)
        assertEquals(before.actor().maxHp + 12, after.actor().maxHp)
        assertEquals(before.actor().availableHitDice + 10, after.actor().availableHitDice)
        val windAfter = after.actor().resources.single { it.pool == Pool.SECOND_WIND }
        assertEquals(1, windAfter.maximum - windAfter.left)
        assertEquals(before.growth?.gains?.get("p1"), after.growth?.priorSkills?.get("p1"))
        assertEquals(after, CampaignDelta.decodeCurrent(CampaignDelta.encodeCurrent(after)))
        assertTrue(faces.isEmpty())
    }
}
