package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue

internal abstract class CampaignRebukeFlowFixture : CombatFixture() {
    protected val spell = CampaignSpell.valueOf("HELLISH_REBUKE")
    protected val npc = ActorId("npc")
    protected val firstNpc = ActorId(ResidentKey.OPENING.instance)
    protected val secondNpc = ActorId(ResidentKey.SECOND.instance)
    protected val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )
    protected val replay = CampaignBattle(catalog, DicePort { error("Journal replay must not use live dice") })

    protected fun input(basis: ClassBasis) = characterInput(basis).copy(
        strength = 10,
        dexterity = 10,
        constitution = 20,
        charisma = 16,
        armor = null,
        shield = false,
    )

    protected fun warlock(selected: Boolean = true, gain: LevelGain? = null) = input(ClassBasis.WARLOCK).build(
        TrialHero("p1", "Хранитель искры", ClassBasis.WARLOCK, "Город под стеклом"),
        battle.armorTable,
        spells = if (selected) setOf(spell) else emptySet(),
        gain = gain,
    )

    protected fun duel(sheet: CharacterSheet, heroFirst: Boolean = false): BattleOutcome {
        faces.addAll(if (heroFirst) listOf(20, 1) else listOf(1, 20))
        return battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
    }

    protected fun struck(sheet: CharacterSheet): BattleOutcome {
        val initial = duel(sheet)
        faces.add(19)
        return battle.act(sheet, initial.journal, BattleOrder.STRIKE)
    }

    protected fun party(selected: Boolean = true): CampaignSessionV2 {
        val heroes = listOf(
            TrialHero("p1", "Хранитель искры", ClassBasis.WARLOCK, "Город под стеклом"),
            TrialHero("p2", "Проводник", ClassBasis.FIGHTER, null),
        )
        val company = Company("p1", "Два путника в городе под стеклом", heroes)
        val world = Setting("Площадь", "Смотритель", "Узнать причину шума", "Полдень", "Лестница", "Туман")
        val base = CampaignSessionV1.initial(company, world).copy(
            phase = CampaignPhase.PLAY,
            sheets = heroes.associate { it.seat to input(it.basis) },
        )
        val game = CampaignSessionV2.upgrade(base, battle.armorTable)
        return game.copy(
            spells = if (selected) mapOf("p1" to listOf(spell.id)) else emptyMap(),
            residents = SceneResidents(neighbours = listOf(Neighbour("Свидетель", "Найти мастера"))),
        )
    }

    protected fun beginParty(game: CampaignSessionV2, heroFirst: Boolean = false, multiple: Boolean = false): PartyResult {
        val heroes = game.actors.values.map { PartyHero(it, 30) }
        val opponents = if (multiple) listOf(ResidentKey.OPENING, ResidentKey.SECOND) else listOf(ResidentKey.OPENING)
        faces.addAll(if (heroFirst) listOf(20, 10, 1) else listOf(1, 2, 20))
        return battle.group.start(game, PartyChallenge(heroes, opponents))
    }

    protected fun CampaignBattleFrame.left(who: ActorId, pool: Pool) = state.fighters.getValue(who).resources.getValue(Resource(pool)).left

    protected fun assertOffer(frame: CampaignBattleFrame, attacker: ActorId, damage: Int = 1) {
        assertEquals(RebukeOffer(ActorId("p1"), attacker, damage, 13), frame.rebuke)
        assertEquals(ActorId("p1"), frame.next)
        assertEquals(0, frame.state.fighters.getValue(attacker).actor.slots.size)
        assertTrue(faces.isEmpty())
    }

    protected fun <T> roundTrip(value: T, type: Class<T>): T = trialJson.readValue(trialJson.writeValueAsBytes(value), type)
}
