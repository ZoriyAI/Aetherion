package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue

internal abstract class CampaignRageFixtureTest : CombatFixture() {
    protected val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )
    protected val replay = CampaignBattle(catalog, DicePort { error("Rage replay must not roll live dice") })

    protected fun rageInput(basis: ClassBasis = ClassBasis.BARBARIAN, armor: HeroArmor? = null) = characterInput(basis).copy(
        strength = 10,
        dexterity = 10,
        constitution = 20,
        armor = armor,
        shield = false,
    )

    protected fun rageSheet(basis: ClassBasis = ClassBasis.BARBARIAN, ability: String? = null, armor: HeroArmor? = null): CharacterSheet =
        rageInput(basis, armor).build(
            TrialHero("p1", "Хранитель перевала", basis, "Город над облаками"),
            battle.armorTable,
            ability?.let { HeldWeapon("p1", "item:" + "a".repeat(32), "weapon:dagger", it) },
        )

    protected fun beginRageBattle(sheet: CharacterSheet, actor: ActorRuntimeState = ActorRuntimeState.fresh(sheet)): BattleOutcome {
        faces.add(20)
        if (sheet.armorProfile.untrainedArmor) faces.add(20)
        faces.add(1)
        return battle.start(sheet, actor, 30)
    }

    protected fun rageParty(basis: ClassBasis = ClassBasis.BARBARIAN, ability: String? = null): CampaignSessionV2 {
        val heroes = listOf(
            TrialHero("p1", "Хранитель перевала", basis, "Город над облаками"),
            TrialHero("p2", "Смотритель маяка", ClassBasis.FIGHTER, null),
        )
        val company = Company("p1", "Два путника на облачном перевале", heroes)
        val world = Setting("Мост", "Посыльный", "Открыть дорогу", "Утро", "Башня", "Ветер")
        val base = CampaignSessionV1.initial(company, world).copy(
            phase = CampaignPhase.PLAY,
            sheets = heroes.associate { it.seat to rageInput(it.basis) },
        )
        val game = CampaignSessionV2.upgrade(base, battle.armorTable)
        return game.copy(
            equipped = ability?.let { mapOf("p1" to HeldWeapon("p1", "item:" + "a".repeat(32), "weapon:dagger", it)) }.orEmpty(),
        )
    }

    protected fun beginRageParty(game: CampaignSessionV2): PartyResult {
        faces.addAll(listOf(20, 10, 1))
        val heroes = game.actors.values.map { PartyHero(it, 30) }
        return battle.group.start(game, PartyChallenge(heroes, listOf(ResidentKey.OPENING)))
    }

    protected fun BattleOutcome.legal() = view["legal"] as List<*>
    protected fun ActorRuntimeState.left(pool: Pool) = resources.single { it.pool == pool }.left

    protected fun assertRageReplay(sheet: CharacterSheet, outcome: BattleOutcome) {
        val journal = trialJson.readValue(trialJson.writeValueAsBytes(outcome.journal), BattleJournal::class.java)
        assertEquals(outcome, replay.resume(sheet, journal))
        assertTrue(faces.isEmpty())
    }

    protected fun assertRageReplay(game: CampaignSessionV2, outcome: PartyResult) {
        val journal = trialJson.readValue(trialJson.writeValueAsBytes(outcome.journal), PartyJournal::class.java)
        val restored = replay.group.resume(game, journal)
        assertEquals(outcome.frame, restored.frame)
        assertEquals(outcome.actors, restored.actors)
        assertEquals(outcome.residents, restored.residents)
        assertEquals(outcome.legal, restored.legal)
        assertEquals(outcome.outcome, restored.outcome)
        assertTrue(faces.isEmpty())
    }
}
