package ai.aetherion.server

import ai.aetherion.rules.Pool
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

internal class MonkAppliedAppearanceTest : MonkAppearanceFixture() {
    @ParameterizedTest
    @ValueSource(strings = ["RU", "EN"])
    fun actionAndBonusDescriptionsFollowExecutedStrikesIncludingMisses(locale: String) {
        prepareAppearance(locale, veteran = false)
        strikeBattle()
        assertFalse(run().containsKey("actionTerm"))
        assertRejected(mapOf("order" to "FLURRY_DEX_DIE"))
        assertFalse(run().containsKey("actionTerm"))
        val hit = hit("ART_DEX_DIE", listOf(12, 1), 3, listOf(20, 6))
        assertAppearance(hit, "MARTIAL_ARTS")
        assertEquals(0, left(Pool.ACTION, hit))
        assertEquals(1, left(Pool.BONUS_ACTION, hit))
        assertAppearance(miss("BONUS_DEX_DIE"), "MARTIAL_ARTS")
        assertFalse(order("END_TURN").containsKey("actionTerm"))
    }

    @ParameterizedTest
    @ValueSource(strings = ["RU", "EN"])
    fun flurryAndFollowKeepTheirDescriptionAcrossReloadWithoutPayingTwice(locale: String) {
        prepareAppearance(locale)
        strikeBattle()
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "FLURRY_DEX_DIE"))
        val first = hit("FLURRY_DEX_DIE", listOf(12, 1), 3, listOf(20, 6))
        assertAppearance(first, "FLURRY_OF_BLOWS")
        assertEquals(1, left(Pool.FOCUS, first))
        assertRetryAndStale(command, first)
        assertAppearance(miss("FOLLOW_STR_FIXED"), "FLURRY_OF_BLOWS")
        assertEquals(1, left(Pool.FOCUS))
        assertEquals(0, left(Pool.BONUS_ACTION))
        assertEquals(1, left(Pool.ACTION))
    }

    @ParameterizedTest
    @ValueSource(strings = ["RU", "EN"])
    fun martialWeaponKeepsItsWeaponIdentityAndReactionUsesMartialIdentity(locale: String) {
        prepareAppearance(locale, veteran = false, weapon = "weapon:quarterstaff")
        strikeBattle()
        assertAppearance(hit("ART_WEAPON_DEX", listOf(12, 1), 3, listOf(20, 6)), "weapon:quarterstaff")
        order("END_TURN")
        val waiting = npc("RETREAT")
        assertTrue("ACCEPT_ART_DEX_DIE" in legal(waiting))
        assertFalse(waiting.containsKey("actionTerm"))
        faces.addAll(listOf(12, 1))
        val reaction = send(CampaignVerb.REACT, mapOf("accept" to true, "martial" to "ACCEPT_ART_DEX_DIE"))
        assertAppearance(reaction, "MARTIAL_ARTS")
        assertEquals(0, left(Pool.REACTION, reaction))
        assertTrue(faces.isEmpty())
    }

    @ParameterizedTest
    @ValueSource(strings = ["RU", "EN"])
    fun oldWorldWithoutOptionalMonkTermsLoadsAndExecutesWithNoInventedDescription(locale: String) {
        prepareAppearance(locale, optional = false)
        val original = saved().base.story.group.worldTerms
        strikeBattle()
        val after = hit("FLURRY_DEX_DIE", listOf(12, 1), 3, listOf(20, 6))
        assertFalse(after.containsKey("actionTerm"))
        assertFalse(run().containsKey("actionTerm"))
        assertEquals(original, saved().base.story.group.worldTerms)
        assertEquals(1, left(Pool.FOCUS))
        assertEquals(null, appliedRecord())
    }

    @ParameterizedTest
    @ValueSource(strings = ["RU", "EN"])
    fun phoneHandoffDoesNotExposeNewDescriptions(locale: String) {
        prepareAppearance(locale, veteran = false, party = true)
        strikeBattle(party = true)
        assertAppearance(hit("ART_DEX_DIE:resident:opening", listOf(12, 1), 3, listOf(20, 6)), "MARTIAL_ARTS")
        val curtain = order("END_TURN")
        assertEquals(setOf("phase", "revision", "seat"), curtain.keys)
        assertEquals(curtain, run())
        assertFalse(reveal("p2").containsKey("actionTerm"))
    }
}

internal abstract class MonkAppearanceFixture : CampaignMonkStrikeFixture() {
    protected fun prepareAppearance(
        locale: String,
        optional: Boolean = true,
        veteran: Boolean = true,
        weapon: String? = null,
        party: Boolean = false,
    ) {
        val members = draft(if (party) 2 else 1).heroes.map {
            it.copy(
                basis = if (it.seat ==
                    "p1"
                ) {
                    ClassBasis.MONK
                } else {
                    ClassBasis.FIGHTER
                },
            )
        }
        send(CampaignVerb.CREATE, Company("p1", "Площадь воздушных караванов", members, worldTerms = monkAppearanceTerms(locale, optional)))
        send(CampaignVerb.ACCEPT)
        members.forEach { hero ->
            if (who != hero.seat) {
                send(CampaignVerb.PASS, mapOf("next" to hero.seat))
                reveal(hero.seat)
            }
            val sheet = characterInput(hero.basis).copy(armor = null, shield = false, strength = 12, dexterity = 14)
            val input = trialJson.valueToTree<ObjectNode>(sheet)
            if (weapon != null && hero.seat == "p1") input.put("weapon", weapon).put("weaponAbility", "STR")
            send(CampaignVerb.SHEET, input)
        }
        if (who != "p1") {
            send(CampaignVerb.PASS, mapOf("next" to "p1"))
            reveal("p1")
        }
        if (veteran) advanceAppearanceHero()
        growthScene = false
    }

    protected fun assertAppearance(view: Map<String, Any?>, key: String) {
        assertEquals(key, view["actionTerm"])
        assertEquals(view, run())
        val terms = requireNotNull(saved().base.story.group.worldTerms)
        assertEquals(
            mapOf("key" to key, "name" to terms.names.getValue(key), "description" to requireNotNull(terms.appearances)[key]),
            appliedRecord(),
        )
    }

    protected fun appliedRecord(): Any? {
        var result: Any? = null
        useStore {
            val frames = campaignTimeline(it.history(base, 0, revision), revision)["frames"] as List<*>
            result = (frames.last() as Map<*, *>)["applied"]
        }
        return result
    }

    private fun advanceAppearanceHero() {
        say("Подниму флаг и открою проход беженцам.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(2, section(run(), "growth")["level"])
    }
}

private fun monkAppearanceTerms(locale: String, optional: Boolean): WorldTerms {
    val ru = locale == "RU"
    val names = mapOf("weapon:quarterstaff" to if (ru) "Дорожный посох" else "Road staff") + if (optional) {
        mapOf("MARTIAL_ARTS" to if (ru) "Ритм ветра" else "Wind rhythm", "FLURRY_OF_BLOWS" to if (ru) "Танец бури" else "Storm dance")
    } else {
        emptyMap()
    }
    val lines =
        mapOf(
            "weapon:quarterstaff" to if (ru) "Дорожный посох описывает плавную дугу." else "The road staff sweeps through a smooth arc.",
        ) +
            if (optional) {
                mapOf(
                    "MARTIAL_ARTS" to if (ru) "Ладонь движется вслед за тихим выдохом." else "An open palm follows a quiet breath.",
                    "FLURRY_OF_BLOWS" to
                        if (ru) "Быстрые движения следуют ритму грозы." else "Swift movements follow the rhythm of thunder.",
                )
            } else {
                emptyMap()
            }
    return WorldTerms(locale, names, appearances = lines)
}
