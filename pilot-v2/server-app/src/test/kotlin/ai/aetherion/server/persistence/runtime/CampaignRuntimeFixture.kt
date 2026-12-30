package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignId
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertFalse
import java.nio.file.Path

internal open class CampaignRuntimeFixture : SituationTrialFixture() {
    protected val group = Company("p1", "Таможня ветров", draft(2).heroes.map { it.copy(basis = ClassBasis.FIGHTER) })
    protected val sheet = characterInput(ClassBasis.FIGHTER).copy(armor = null, shield = false)
    protected val faces = ArrayDeque<Int>()
    protected var reply = "SHORT"
    protected var action = "RETREAT"
    protected var revision = 0L
    protected var who = "p1"
    protected open val gm = StoryPort { role, context ->
        val result = when (role) {
            StoryRole.ADVANCEMENT, StoryRole.SERVICE_INTENT, StoryRole.ACCOUNT_REVIEW -> error("unexpected evidence assessment")
            StoryRole.ARCHITECT -> Setting("Мост", "Дина", "Ночлег", "Полдень", "Ключ", "Туман")
            StoryRole.ACTIVITY -> ActivityOffer(reply.takeIf { it in listOf("SHORT", "LONG", "DUEL") } ?: "NONE", "")
            StoryRole.GM -> SceneOffer(reply, "Ветер стих.", "")
            StoryRole.CHECK -> mapOf("skill" to "NONE", "ability" to "", "dc" to "", "onSuccess" to "", "onFailure" to "")
            StoryRole.TACTIC -> {
                assertFalse("initiative" in context || "conditionInstances" in context)
                mapOf("order" to action)
            }
        }
        trialJson.writeValueAsString(result)
    }

    protected fun run(command: CampaignCommand? = null, id: CampaignId = base): Map<String, Any?> {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            var view: Map<String, Any?>? = null
            useStore {
                val turn = TurnDispatcher(it, pin, gm, catalog, DicePort { faces.removeFirst() })
                view = if (command != null) turn.dispatch(id, command) else turn.read(id)
            }
            return requireNotNull(view)
        }
    }

    protected fun cmd(verb: CampaignVerb, input: Any = emptyMap<String, String>()) =
        CampaignCommand(revision.toString().padStart(32, '0'), revision, who, verb, trialJson.valueToTree(input))

    protected fun send(verb: CampaignVerb, input: Any = emptyMap<String, String>()) = run(cmd(verb, input)).also { revision++ }

    protected fun say(words: String) =
        send(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine(who, MoveKind.FREE, null, words)))

    protected fun completeLongRest(): Map<String, Any?> {
        repeat(8) { send(CampaignVerb.REST_STEP, mapOf("activity" to "SLEEP")) }
        return send(CampaignVerb.REST_FINISH)
    }

    protected fun launch() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, sheet)
    }
}
