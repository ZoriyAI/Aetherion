package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.LegalAction
import ai.aetherion.rules.TableEngine
import ai.aetherion.skin.SkinLocale

class ItemTable internal constructor(private val snapshot: CampaignSnapshot, private val engine: TableEngine) {
    private val presentation = ItemPresentation(snapshot.skin)
    val stateVersion: Long get() = snapshot.stateVersion

    fun present(observer: ActorId, locale: SkinLocale, output: ObserverOutputPort) {
        val item = snapshot.state.entities.single { it.id == snapshot.itemEntityId }
        output.send(presentation.render(snapshot.grant, item, observer, locale, snapshot.stateVersion))
    }

    /** Internal adjudication state. Output ports accept only observer projections. */
    fun campaignState(): CampaignState = snapshot.state

    fun legalActions(actorId: ActorId): List<LegalAction> = engine.actions(snapshot.state, actorId)
}
